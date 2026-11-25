import {mkdir,readFile,readdir,writeFile} from 'node:fs/promises';
import {dirname,resolve} from 'node:path';
import {ensure,sha256} from '../../shared/execution-protocol.js';
import {authorized} from './service.js';
import {buildProjectImage} from './project-image.js';
import {executeProjectTest,validateProjectRequest} from './project-execution.js';
import {COMMIT,REPOSITORY,withProjectSource} from '../../shared/project-source.js';

const MAX_BODY=256*1024,MAX_QUEUED=64;
const defaultPrepare=(project,baseImage)=>withProjectSource(project,source=>buildProjectImage({source,commitSha:project.commitSha,baseImage}));

// Serviço dos testes por projeto. Uma tarefa por vez, para que a medição de um teste não sofra
// interferência de outro. `gate` informa se o isolamento do executor está validado.
export function createProjectExecutionService({token,root,baseImage,gate,prepare=defaultPrepare,execute=executeProjectTest}) {
  const directory=resolve(root),images=new Map(),tests=new Map(),queue=[];
  let active=false,closed=false,blocked=null;
  const imageKey=project=>sha256({repository_url:project.repositoryUrl,commit_sha:project.commitSha,base_image:baseImage()});

  async function persist(kind,id,record) {
    await mkdir(directory,{recursive:true,mode:0o700});
    const file=resolve(directory,`${kind}-${id}.json`);ensure(dirname(file)===directory,'Invalid journal path');
    await writeFile(file,JSON.stringify(record),{mode:0o600});
  }
  async function drain() {
    if(active || closed || blocked)return;
    const task=queue.shift();if(!task)return;
    active=true;
    try{await task();}catch(error){blocked=String(error.message).slice(0,300);}finally{active=false;queueMicrotask(drain);}
  }
  const enqueue=task=>{queue.push(task);queueMicrotask(drain);};

  function requestImage(body) {
    const project={repositoryUrl:body?.repository_url,commitSha:body?.commit_sha};
    ensure(REPOSITORY.test(project.repositoryUrl ?? '') && COMMIT.test(project.commitSha ?? ''),'Invalid project');
    const id=imageKey(project),current=images.get(id);
    if(current && current.status!=='failed')return {id,...current};
    ensure(queue.length<MAX_QUEUED,'Queue full');
    const record={status:'preparing',repository_url:project.repositoryUrl,commit_sha:project.commitSha,image:null,error:null};
    images.set(id,record);
    enqueue(async()=>{
      try{Object.assign(record,{status:'ready',image:await prepare(project,baseImage())});}
      catch(error){Object.assign(record,{status:'failed',error:String(error.message).slice(0,4000)});}
      await persist('image',id,record);
    });
    return {id,...record};
  }
  function requestTest(body) {
    const request=validateProjectRequest(body),hash=sha256(body),current=tests.get(request.job_id);
    if(current) {
      ensure(current.request_sha256===hash,'Job identity already used');
      return {job_id:request.job_id,status:current.status};
    }
    ensure([...images.values()].some(record=>record.status==='ready' && record.image.image_id===request.image_id),'Unknown project image');
    ensure(queue.length<MAX_QUEUED,'Queue full');
    const record={status:'pending',request_sha256:hash,result:null},controller=new AbortController();
    tests.set(request.job_id,Object.defineProperty(record,'controller',{value:controller,enumerable:false}));
    enqueue(async()=>{
      record.status='running';await persist('test',request.job_id,record);
      record.result=await execute(body,{signal:controller.signal});
      record.status='finished';await persist('test',request.job_id,record);
    });
    return {job_id:request.job_id,status:record.status};
  }

  return {
    async recover() {
      await mkdir(directory,{recursive:true,mode:0o700});
      for(const name of await readdir(directory)) {
        const match=name.match(/^(image|test)-([a-f0-9-]{36,64})\.json$/);if(!match)continue;
        const record=JSON.parse(await readFile(resolve(directory,name),'utf8'));
        if(match[1]==='image'){if(record.status==='ready')images.set(match[2],record);continue;}
        // Um teste interrompido pelo reinício não é reexecutado em silêncio: quem pediu decide.
        if(record.status!=='finished')Object.assign(record,{status:'finished',result:{status:'infrastructure_error',tests:[],stderr:'Executor reiniciado durante a execução.'}});
        tests.set(match[2],record);
      }
    },
    async handle(request,response) {
      const send=(code,data)=>{response.writeHead(code,{'Content-Type':'application/json','Cache-Control':'no-store'});response.end(JSON.stringify(data));};
      if(!authorized(request.headers.authorization,token))return send(401,{error:'Unauthorized'});
      const image=request.url.match(/^\/v2\/images\/([a-f0-9]{64})$/),job=request.url.match(/^\/v2\/tests\/([a-f0-9-]{36})$/);
      if(request.method==='GET' && image)return images.has(image[1]) ? send(200,{id:image[1],...images.get(image[1])}) : send(404,{error:'Image not found'});
      if(request.method==='GET' && job)return tests.has(job[1]) ? send(200,tests.get(job[1])) : send(404,{error:'Test not found'});
      if(request.method==='DELETE' && job) {
        const record=tests.get(job[1]);if(!record)return send(404,{error:'Test not found'});
        record.controller?.abort();return send(202,{status:'cancellation_requested'});
      }
      if(request.method!=='POST' || !['/v2/images','/v2/tests'].includes(request.url))return send(404,{error:'Not found'});
      if(closed || blocked || !await gate())return send(503,{error:blocked ?? 'Isolation not validated'});
      try {
        const chunks=[];let bytes=0;
        for await(const chunk of request){bytes+=chunk.length;ensure(bytes<=MAX_BODY,'Request too large');chunks.push(Buffer.from(chunk));}
        const body=JSON.parse(Buffer.concat(chunks).toString('utf8'));
        return send(202,request.url==='/v2/images' ? requestImage(body) : requestTest(body));
      }catch(error){return send(error.message==='Queue full' ? 503 : 422,{error:'Invalid or unsupported project request'});}
    },
    async close(){closed=true;for(const record of tests.values())record.controller?.abort();},
  };
}
