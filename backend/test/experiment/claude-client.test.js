import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {claudeExecutable,createClaudeClient} from '../../src/experiment/claude/client.js';

const model='claude-sonnet-5-5';
const good=[{type:'system',subtype:'init',session_id:'s1'},{type:'assistant',message:{model}},
  {type:'result',subtype:'success',is_error:false,session_id:'s1',usage:{},modelUsage:{[model]:{}},structured_output:{ok:true}}].map(event=>JSON.stringify(event)).join('\n');
const request={workspace:'.',prompt:'entrada',timeoutMs:1000,schema:{type:'object',properties:{},required:[]},systemPromptFile:'i.txt',
  effort:'low',maxTurns:5,sessionId:'3f2b8c1e-6f2a-4c0d-9a53-0d5f2f1b7a10'};

function fakeStart({stdout='',code=0,hang=false,error=null}={}) {
  const calls=[];
  const start=(executable,args,options)=>{
    const child=new EventEmitter();let input='';
    child.stdout=new EventEmitter();child.stderr=new EventEmitter();
    child.stdin=Object.assign(new EventEmitter(),{end:value=>{input=value;calls.at(-1).input=input;}});
    child.kill=()=>setImmediate(()=>child.emit('close',null));
    calls.push({executable,args,options});
    setImmediate(()=>{
      if(error)return child.emit('error',error);
      if(hang)return;
      child.stdout.emit('data',Buffer.from(stdout));child.emit('close',code);
    });
    return child;
  };
  return {start,calls};
}

test('entrega a entrada pela entrada padrão, sem shell, no diretório preparado',async()=>{
  const {start,calls}=fakeStart({stdout:good});
  const call=createClaudeClient({start,executable:'claude',environment:corrections=>({PATH:'x',corrections})});
  const response=await call({...request,workspace:'/tmp/caso',formatCorrections:1});
  assert.equal(response.failure,null);assert.deepEqual(response.output,{ok:true});
  assert.equal(calls[0].input,'entrada');assert.ok(!calls[0].args.includes('entrada'));
  assert.equal(calls[0].options.shell,false);assert.match(calls[0].options.cwd,/caso$/);assert.deepEqual(calls[0].options.env,{PATH:'x',corrections:1});
});

test('tempo esgotado e cancelamento encerram o processo',async()=>{
  const slow=createClaudeClient({start:fakeStart({hang:true}).start,executable:'claude'});
  assert.equal((await slow({...request,timeoutMs:20})).failure,'timeout');
  const controller=new AbortController(),pending=slow({...request,signal:controller.signal});
  controller.abort();assert.equal((await pending).failure,'cancelled');
});

test('código de saída e falha ao iniciar não viram resposta válida',async()=>{
  const broken=createClaudeClient({start:fakeStart({stdout:good,code:1}).start,executable:'claude'});
  assert.equal((await broken(request)).failure,'process_error');
  const missing=createClaudeClient({start:fakeStart({error:new Error('ENOENT')}).start,executable:'claude'});
  await assert.rejects(missing(request),/não pôde ser iniciado/);
});

test('localiza o executável instalado pelo npm no Windows',()=>{
  const env={Path:'C:\\a;C:\\nvm'},found=claudeExecutable(env,'win32',path=>path.includes('nvm') && path.includes('claude-code'));
  assert.match(found,/claude-code.bin.claude\.exe$/);
  assert.equal(claudeExecutable({CLAUDE_EXECUTABLE:'D:/claude.exe'},'win32',()=>false),'D:/claude.exe');
  assert.equal(claudeExecutable({PATH:'/usr/bin'},'linux',()=>false),'claude');
});
