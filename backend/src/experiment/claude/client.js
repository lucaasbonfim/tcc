import {spawn} from 'node:child_process';
import {existsSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {assert} from '../../research/shared/errors.js';
import {buildArguments} from './arguments.js';
import {claudeEnvironment} from './environment.js';
import {readResult} from './result.js';

const MAX_OUTPUT_BYTES=32*1024*1024;

// No Windows o comando `claude` é um script; o processo precisa do executável para não usar shell.
export function claudeExecutable(env=process.env,platform=process.platform,exists=existsSync) {
  if(env.CLAUDE_EXECUTABLE)return env.CLAUDE_EXECUTABLE;
  if(platform!=='win32')return 'claude';
  const path=env.PATH ?? env.Path ?? '';
  for(const directory of path.split(';').filter(Boolean)) {
    for(const candidate of [join(directory,'claude.exe'),join(directory,'node_modules/@anthropic-ai/claude-code/bin/claude.exe')])
      if(exists(candidate))return candidate;
  }
  return 'claude';
}

export function createClaudeClient({start=spawn,executable=claudeExecutable(),environment=corrections=>claudeEnvironment(process.env,corrections)}={}) {
  return async function call({workspace,prompt,timeoutMs,signal,formatCorrections,...options}) {
    assert(typeof prompt==='string' && prompt.trim().length>0,'Entrada da chamada obrigatória.',422);
    assert(Number.isInteger(timeoutMs) && timeoutMs>0,'Limite de tempo inválido.',422);
    const cwd=resolve(workspace),args=buildArguments(options);
    signal?.throwIfAborted();
    const startedAt=new Date(),outcome=await run();
    const read=readResult(outcome.stdout);
    const failure=outcome.interruption ?? (outcome.code===0 || read.failure ? read.failure : 'process_error');
    return {...read,failure,exit_code:outcome.code,stderr:outcome.stderr,stdout:outcome.stdout,
      started_at:startedAt.toISOString(),elapsed_ms:Date.now()-startedAt.getTime()};

    function run() {
      return new Promise((done,reject)=>{
        // A entrada vai pela entrada padrão: não aparece na linha de comando nem tem limite de tamanho dela.
        const child=start(executable,args,{cwd,env:environment(formatCorrections),windowsHide:true,shell:false,stdio:['pipe','pipe','pipe']});
        const stdout=[],stderr=[];let bytes=0,interruption=null;
        const stop=reason=>{interruption ??= reason;child.kill('SIGKILL');};
        const timer=setTimeout(()=>stop('timeout'),timeoutMs),abort=()=>stop('cancelled');
        signal?.addEventListener('abort',abort,{once:true});
        const finish=()=>{clearTimeout(timer);signal?.removeEventListener('abort',abort);};
        const collect=target=>chunk=>{bytes+=chunk.length;if(bytes>MAX_OUTPUT_BYTES)stop('output_limit');else target.push(Buffer.from(chunk));};
        child.stdout.on('data',collect(stdout));child.stderr.on('data',collect(stderr));
        child.on('error',error=>{finish();reject(Object.assign(new Error('Claude Code não pôde ser iniciado.'),{statusCode:503,cause:error}));});
        child.on('close',code=>{finish();done({code,interruption,stdout:Buffer.concat(stdout).toString('utf8'),
          stderr:Buffer.concat(stderr).toString('utf8').slice(0,20000)});});
        child.stdin.on('error',()=>{});
        child.stdin.end(prompt);
      });
    }
  };
}
