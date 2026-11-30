import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createExecutionFixture,databaseUrl,withExperiment} from '../../../test-support/experiment-database.js';
import {createAgentCalls} from '../../../src/experiment/claude/agent-calls.js';
import {createWorkspaces} from '../../../src/experiment/claude/workspace.js';

const options={skip:!databaseUrl},model='claude-sonnet-5-5';
const answer=(extra={})=>({failure:null,output:{ok:true},stdout:'{}',format_errors:[],claude_code_version:'2.1.330',response_models:[model],auxiliary_models:[],
  usage:{input:1,output:2,cache_read:3,cache_creation:4},session_usage:{[model]:{outputTokens:2}},compactions:0,retries:[],rate_limit:null,elapsed_ms:5,...extra});
const request={task:'analise',files:[{path:'segmentos.json',content:'[]'}],prompt:'Analise.',schema:{type:'object',properties:{},required:[]},maxTurns:5,timeoutMs:1000};
const session={instructions:'Você é o Agente 1.',effort:'medium'};

const withCalls=(answers,action)=>withExperiment(async context=>{
  const root=await mkdtemp(join(tmpdir(),'tcc-calls-')),requests=[];
  const client=async input=>{requests.push(input);const next=answers.shift();if(next instanceof Error)throw next;return next;};
  try {
    const execution=await createExecutionFixture(context);
    const calls=createAgentCalls({...context,client,workspaces:createWorkspaces(root)});
    const rows=async()=>(await context.pool.query('SELECT c.* FROM experiment.agent_calls c JOIN experiment.agent_sessions s ON s.id=c.session_id WHERE s.execution_id=$1 ORDER BY c.sequence',[execution.id])).rows;
    return await action({...context,calls,execution,requests,rows});
  }finally{await rm(root,{recursive:true,force:true});}
});

test('registra entradas, saída e consumo, e retoma a sessão na chamada seguinte',options,()=>withCalls([answer(),
  answer({session_usage:{[model]:{outputTokens:4},'claude-haiku-5-5':{inputTokens:10,outputTokens:1}},auxiliary_models:['claude-haiku-5-5']}),
  answer({session_usage:{[model]:{outputTokens:6},'claude-haiku-5-5':{inputTokens:15,outputTokens:1}},auxiliary_models:['claude-haiku-5-5']})],async({calls,execution,requests,rows,store})=>{
  const agent=await calls.openSession(execution.id,'agent1',session);
  for(const prompt of ['Analise.','Elabore.','Continue.'])assert.equal((await calls.call(agent,{...request,prompt})).outcome,'valid');
  assert.deepEqual(requests.map(item=>item.resume),[false,true,true]);
  assert.equal(new Set(requests.map(item=>item.sessionId)).size,1);assert.equal(requests[0].formatCorrections,2);
  const saved=await rows();
  assert.deepEqual(saved.map(row=>[row.sequence,row.status,Number(row.output_tokens)]),[[1,'completed',2],[2,'completed',2],[3,'completed',2]]);
  assert.deepEqual(saved.map(row=>row.auxiliary_usage['claude-haiku-5-5']?.inputTokens ?? 0),[0,10,5]);
  assert.deepEqual((await store.json(saved[0].input)).prompt,'Analise.');assert.deepEqual(await store.json(saved[0].output),{ok:true});
  assert.equal(saved[0].manifest[0].path,'segmentos.json');
}));

test('a mesma sessão não aceita outras instruções',options,()=>withCalls([],async({calls,execution})=>{
  const first=await calls.openSession(execution.id,'agent2',session);
  assert.equal((await calls.openSession(execution.id,'agent2',session)).id,first.id);
  await assert.rejects(calls.openSession(execution.id,'agent2',{...session,instructions:'Outra.'}),/outras instruções/);
}));

test('conteúdo inválido é devolvido com os erros e o limite de correções é por chamada',options,()=>withCalls([
  answer({output:{ok:false}}),answer({output:{ok:true}}),
  answer({output:{ok:false},format_errors:['campo ausente']}),answer({output:{ok:false}}),
  answer({failure:'format_exhausted',output:null,format_errors:['a','b','c']})],async({calls,execution,requests,rows})=>{
  const agent=await calls.openSession(execution.id,'agent1',session),validate=output=>output.ok ? [] : ['segmento inexistente: PROJ-S999'];
  const fixed=await calls.call(agent,request,{validate});
  assert.deepEqual([fixed.outcome,fixed.format_corrections],['valid',1]);
  assert.match(requests[1].prompt,/PROJ-S999/);assert.equal(requests[1].formatCorrections,1);assert.equal(requests[1].resume,true);
  const refused=await calls.call(agent,request,{validate});
  assert.deepEqual([refused.outcome,refused.format_corrections,refused.errors],['structural_failure',2,['segmento inexistente: PROJ-S999']]);
  const exhausted=await calls.call(agent,request,{validate});
  assert.equal(exhausted.outcome,'structural_failure');assert.deepEqual(exhausted.errors,['a','b','c']);
  const saved=await rows();
  assert.deepEqual(saved.map(row=>row.failure),['invalid_content',null,'invalid_content','invalid_content','format_exhausted']);
  assert.equal(saved[1].corrects_call_id,saved[0].id);assert.equal(saved[2].corrects_call_id,null);
}));

test('interrupções são distinguidas e ficam registradas',options,()=>withCalls([
  answer({failure:'usage_limit',output:null,rate_limit:{status:'rejected',resets_at:'2026-11-25T01:20:00.000Z'}}),answer({failure:'model_mismatch',response_models:['claude-opus-5-5']}),
  answer({failure:'paid_credits'}),answer({failure:'timeout',output:null}),answer({failure:'context_exceeded',output:null}),new Error('sem processo')],async({calls,execution,rows,requests})=>{
  const agent=await calls.openSession(execution.id,'agent1',session),kinds=[];
  for(let i=0;i<4;i++)await calls.call(agent,request).catch(error=>kinds.push([error.kind,error.resumeAfter ?? null]));
  assert.deepEqual(kinds,[['usage_limit','2026-11-25T01:20:00.000Z'],['invalidated',null],['invalidated',null],['service_failure',null]]);
  assert.deepEqual((await calls.call(agent,request)).outcome,'impediment');
  await assert.rejects(calls.call(agent,request),/sem processo/);
  assert.deepEqual((await rows()).map(row=>row.failure),['usage_limit','model_mismatch','paid_credits','timeout','context_exceeded','process_error']);
  // Sem resposta válida ainda, cada tentativa começa uma sessão nova do modelo.
  assert.ok(requests.every(item=>item.resume===false));assert.equal(new Set(requests.map(item=>item.sessionId)).size,requests.length);
}));
