import {randomBytes} from 'node:crypto';
import {execFile} from 'node:child_process';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {promisify} from 'node:util';
import {pathToFileURL} from 'node:url';
import {root,systemEnvironment} from './local-executor.mjs';

const exec=promisify(execFile),directory=join(root,'.local','services');
export const DATABASE=Object.freeze({container:'tcc-experiment-db',volume:'tcc-experiment-db',port:55433,name:'tcc_experiment',user:'tcc',
  image:'pgvector/pgvector@sha256:b513c48566e4777cd3370451400000c78eda6a08131d68f4c31d4a76f27bd8fd'});
export const OLLAMA=Object.freeze({container:'tcc-ollama',volume:'tcc-ollama',port:11434,model:'bge-m3',
  image:'ollama/ollama@sha256:1cabd20e1762a7a8444bf4a7110b346d923cd77ab6c97c984434140638c913ec'});

async function runDocker(args,{timeout=1200000,env={}}={}) {
  return (await exec('docker',args,{cwd:root,env:{...systemEnvironment(),...env},windowsHide:true,timeout,maxBuffer:8*1024*1024})).stdout.trim();
}
async function password() {
  const file=join(directory,'database.json');
  try{return JSON.parse(await readFile(file,'utf8')).password;}catch(error){if(error.code!=='ENOENT')throw error;}
  const value=randomBytes(24).toString('hex');
  await mkdir(directory,{recursive:true,mode:0o700});await writeFile(file,JSON.stringify({password:value}),{mode:0o600});
  return value;
}
async function ensureContainer(service,args,options,docker) {
  let state=null;
  try{state=await docker(['container','inspect',service.container,'--format','{{.State.Running}}']);}catch{/* ainda não existe */}
  if(state==='true')return;
  if(state==='false'){await docker(['start',service.container]);return;}
  // As portas ficam só na própria máquina.
  await docker(['run','-d','--name',service.container,'-p',`127.0.0.1:${service.port}:${service.internal}`,'-v',`${service.volume}:${service.data}`,...args,service.image],options);
}
async function until(action,message,attempts=60) {
  for(let i=0;i<attempts;i++) {
    try{return await action();}catch{await new Promise(resolve=>setTimeout(resolve,1000));}
  }
  throw new Error(message);
}

export async function startLocalServices({docker=runDocker,secret=password,fetchImpl=fetch}={}) {
  const databasePassword=await secret();
  // A senha passa pelo ambiente do processo e não aparece na linha de comando.
  await ensureContainer({...DATABASE,internal:5432,data:'/var/lib/postgresql/data'},
    ['-e','POSTGRES_PASSWORD','-e',`POSTGRES_USER=${DATABASE.user}`,'-e',`POSTGRES_DB=${DATABASE.name}`],{env:{POSTGRES_PASSWORD:databasePassword}},docker);
  await until(()=>docker(['exec',DATABASE.container,'pg_isready','-q','-h','127.0.0.1','-U',DATABASE.user,'-d',DATABASE.name]),'Banco local não respondeu.');
  await ensureContainer({...OLLAMA,internal:11434,data:'/root/.ollama'},[],{},docker);
  const tags=await until(async()=>{
    const response=await fetchImpl(`http://127.0.0.1:${OLLAMA.port}/api/tags`,{signal:AbortSignal.timeout(2000)});
    if(!response.ok)throw new Error('indisponível');
    return response.json();
  },'Ollama local não respondeu.');
  if(!tags.models?.some(model=>model.name===`${OLLAMA.model}:latest`))await docker(['exec',OLLAMA.container,'ollama','pull',OLLAMA.model]);
  return {DB_HOST:'127.0.0.1',DB_PORT:String(DATABASE.port),DB_NAME:DATABASE.name,DB_USER:DATABASE.user,DB_PASSWORD:databasePassword,DB_SSL:'false',
    OLLAMA_URL:`http://127.0.0.1:${OLLAMA.port}`,EXPERIMENT_EMBEDDING_MODEL:process.env.EXPERIMENT_EMBEDDING_MODEL || OLLAMA.model};
}

if(process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url) {
  try{await startLocalServices();console.log(`Banco local em 127.0.0.1:${DATABASE.port} e Ollama em 127.0.0.1:${OLLAMA.port}.`);}
  catch(error){console.error(error.message);process.exitCode=1;}
}
