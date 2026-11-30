import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {mkdtemp,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {sha256} from '../../shared/execution-protocol.js';
import {createProjectExecutionService} from '../src/project-service.js';

const token='test-token-for-project-executor-32-bytes',imageId=`sha256:${'e'.repeat(64)}`;
const project={repository_url:'https://github.com/example/repo',commit_sha:'a'.repeat(40)},code='class RegraTest {}';
const testRequest=(extra={})=>({protocol_version:2,job_id:randomUUID(),image_id:imageId,test:{class_name:'RegraTest',code,sha256:sha256(code)},...extra});

async function withService(options,action) {
  const root=options.root ?? await mkdtemp(join(tmpdir(),'tcc-project-service-'));
  const service=createProjectExecutionService({token,root,baseImage:()=>`sha256:${'b'.repeat(64)}`,gate:async()=>true,
    prepare:async()=>({image_id:imageId}),execute:async request=>({status:'executed',job_id:request.job_id,tests:[]}),...options});
  await service.recover();
  const server=createServer((request,response)=>service.handle(request,response)).listen(0);
  const base=`http://127.0.0.1:${server.address().port}`;
  const call=async(path,method='GET',body)=>{
    const response=await fetch(base+path,{method,headers:{Authorization:`Bearer ${token}`},body:body && JSON.stringify(body)});
    return {status:response.status,data:await response.json()};
  };
  const until=async(path,done)=>{for(let i=0;i<100;i++){const {data}=await call(path);if(done(data))return data;await new Promise(next=>setTimeout(next,10));}assert.fail(`sem conclusão: ${path}`);};
  const ready=async()=>{const {data}=await call('/v2/images','POST',project);return until(`/v2/images/${data.id}`,record=>record.status!=='preparing');};
  try{return await action({call,until,ready,base,service,root});}
  finally{await service.close();server.close();if(!options.root)await rm(root,{recursive:true,force:true});}
}

test('prepara a imagem uma vez e executa um teste por vez',()=>{
  let preparations=0,running=0,maximum=0;
  return withService({prepare:async()=>{preparations++;return {image_id:imageId};},execute:async request=>{
    running++;maximum=Math.max(maximum,running);await new Promise(next=>setTimeout(next,20));running--;return {status:'executed',job_id:request.job_id,tests:[]};
  }},async({call,until,ready})=>{
    await ready();await ready();assert.equal(preparations,1);
    const requests=[testRequest(),testRequest(),testRequest()];
    for(const request of requests)assert.equal((await call('/v2/tests','POST',request)).status,202);
    for(const request of requests)assert.equal((await until(`/v2/tests/${request.job_id}`,record=>record.status==='finished')).result.status,'executed');
    assert.equal(maximum,1);
  });
});

test('repetir o mesmo pedido não executa de novo; pedido diferente com o mesmo identificador é recusado',()=>{
  let executions=0;
  return withService({execute:async()=>{executions++;return {status:'executed',tests:[]};}},async({call,until,ready})=>{
    await ready();const request=testRequest();
    await call('/v2/tests','POST',request);await until(`/v2/tests/${request.job_id}`,record=>record.status==='finished');
    assert.equal((await call('/v2/tests','POST',request)).data.status,'finished');assert.equal(executions,1);
    assert.equal((await call('/v2/tests','POST',{...request,limits:{memory:536870912}})).status,422);
  });
});

test('falha na preparação é informada e pode ser refeita',()=>{
  let attempts=0;
  return withService({prepare:async()=>{if(++attempts===1)throw new Error('Project compilation failed: A.java');return {image_id:imageId};}},async({ready})=>{
    const failed=await ready();assert.equal(failed.status,'failed');assert.match(failed.error,/A\.java/);
    assert.equal((await ready()).status,'ready');
  });
});

test('exige autenticação, isolamento validado e imagem conhecida',()=>withService({},async({call,base,ready})=>{
  assert.equal((await fetch(`${base}/v2/images/${'a'.repeat(64)}`)).status,401);
  assert.equal((await call('/v2/tests','POST',testRequest())).status,422);
  assert.equal((await call('/v2/images','POST',{...project,commit_sha:'main'})).status,422);
  await ready();assert.equal((await call('/v2/tests','POST',testRequest({image_id:`sha256:${'f'.repeat(64)}`}))).status,422);
}).then(()=>withService({gate:async()=>false},async({call})=>assert.equal((await call('/v2/images','POST',project)).status,503))));

test('cancelamento chega à execução',()=>withService({execute:(_request,{signal})=>new Promise(done=>{
  const stop=()=>done({status:'cancelled',tests:[]});
  if(signal.aborted)stop();else signal.addEventListener('abort',stop);
})},async({call,until,ready})=>{
  await ready();const request=testRequest();
  await call('/v2/tests','POST',request);await until(`/v2/tests/${request.job_id}`,record=>record.status==='running');
  assert.equal((await call(`/v2/tests/${request.job_id}`,'DELETE')).status,202);
  assert.equal((await until(`/v2/tests/${request.job_id}`,record=>record.status==='finished')).result.status,'cancelled');
}));

test('falha de limpeza bloqueia novos pedidos',()=>withService({execute:async()=>{throw new Error('Container cleanup failed; executor must be disabled');}},async({call,ready})=>{
  await ready();await call('/v2/tests','POST',testRequest());await new Promise(next=>setTimeout(next,50));
  const refused=await call('/v2/tests','POST',testRequest());assert.equal(refused.status,503);assert.match(refused.data.error,/cleanup/);
}));

test('reinício recupera imagens e não reexecuta teste interrompido',async()=>{
  const root=await mkdtemp(join(tmpdir(),'tcc-project-service-')),id=randomUUID();
  try {
    await withService({root},({ready})=>ready());
    await writeFile(join(root,`test-${id}.json`),JSON.stringify({status:'running',request_sha256:'x',result:null}));
    let prepared=0;
    await withService({root,prepare:async()=>{prepared++;},execute:async()=>assert.fail('não deveria executar')},async({call,ready})=>{
      assert.equal((await ready()).status,'ready');assert.equal(prepared,0);
      assert.equal((await call(`/v2/tests/${id}`)).data.result.status,'infrastructure_error');
    });
  }finally{await rm(root,{recursive:true,force:true});}
});
