import {spawn} from 'node:child_process';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {ensure} from '../../shared/execution-protocol.js';

export const REPOSITORY=/^https:\/\/github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
export const COMMIT=/^[a-f0-9]{40}$/;

function runGit(args,{cwd,timeout=180000}) {
  return new Promise((resolve,reject)=>{
    const env={GIT_TERMINAL_PROMPT:'0',GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:process.platform==='win32' ? 'NUL' : '/dev/null'};
    for(const [key,value] of Object.entries(process.env))if(['PATH','SYSTEMROOT','TEMP','TMP','HOME','USERPROFILE'].includes(key.toUpperCase()))env[key]=value;
    const child=spawn('git',args,{cwd,env,windowsHide:true,shell:false,stdio:['ignore','pipe','pipe']}),stdout=[],stderr=[];
    const timer=setTimeout(()=>child.kill('SIGKILL'),timeout);
    child.stdout.on('data',chunk=>stdout.push(chunk));child.stderr.on('data',chunk=>stderr.push(chunk));
    child.on('error',error=>{clearTimeout(timer);reject(error);});
    child.on('close',code=>{clearTimeout(timer);resolve({code,stdout:Buffer.concat(stdout).toString('utf8'),stderr:Buffer.concat(stderr).toString('utf8')});});
  });
}

// Obtém exatamente o commit pedido. O git confere os objetos baixados; nada do projeto é executado.
export async function withProjectSource({repositoryUrl,commitSha},action,{git=runGit}={}) {
  ensure(REPOSITORY.test(repositoryUrl ?? '') && COMMIT.test(commitSha ?? ''),'Invalid project repository or commit');
  const directory=await mkdtemp(join(tmpdir(),'tcc-project-source-'));
  const run=async(...args)=>{
    const result=await git(['-c','core.autocrlf=false','-c','core.symlinks=false','-c','core.hooksPath=','-c','protocol.allow=never','-c','protocol.https.allow=always',...args],{cwd:directory});
    ensure(result.code===0,`Project source unavailable: ${result.stderr.slice(-500)}`);
    return result.stdout.trim();
  };
  try {
    await run('init','-q');
    await run('fetch','-q','--depth','1','--no-tags',`${repositoryUrl}.git`,commitSha);
    await run('checkout','-q','--detach',commitSha);
    ensure(await run('rev-parse','HEAD')===commitSha,'Project source does not match the commit');
    return await action(directory);
  }finally{await rm(directory,{recursive:true,force:true,maxRetries:3});}
}
