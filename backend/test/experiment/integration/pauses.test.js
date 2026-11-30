import test from 'node:test';
import assert from 'node:assert/strict';
import {createExecutionFixture,databaseUrl,withExperiment} from '../../../test-support/experiment-database.js';
import {CallError} from '../../../src/experiment/claude/agent-calls.js';
import {createPauseControl} from '../../../src/experiment/execution/pauses.js';

const options={skip:!databaseUrl};
const withControl=action=>withExperiment(async context=>{
  const execution=await createExecutionFixture(context),clock={value:Date.parse('2026-11-25T00:00:00Z')},waits=[],states=[];
  const state=async()=>(await context.pool.query('SELECT status,status_reason,resume_after FROM experiment.executions WHERE id=$1',[execution.id])).rows[0];
  const control=createPauseControl({pool:context.pool,now:()=>clock.value,sleep:async until=>{states.push((await state()).status);waits.push(until-clock.value);clock.value=until;}});
  const pauses=async()=>(await context.pool.query('SELECT reason,started_at,finished_at FROM experiment.execution_pauses WHERE execution_id=$1 ORDER BY started_at',[execution.id])).rows;
  const failing=(...errors)=>async()=>{const error=errors.shift();if(error)throw error;return 'concluída';};
  return action({...context,execution,control,waits,states,state,pauses,failing});
});
const limit=resumeAfter=>new CallError('usage_limit','usage_limit',{resumeAfter}),service=()=>new CallError('service_failure','timeout');

test('limite da assinatura pausa até o horário informado e continua',options,()=>withControl(async({control,execution,waits,states,state,pauses,failing})=>{
  assert.equal(await control.run(execution.id,failing(limit('2026-11-25T01:20:00Z'),limit(null))),'concluída');
  assert.deepEqual(waits,[81*60000,30*60000]);assert.deepEqual(states,['paused','paused']);
  assert.deepEqual(await state(),{status:'running',status_reason:null,resume_after:null});
  const saved=await pauses();
  assert.deepEqual(saved.map(row=>[row.reason,row.finished_at-row.started_at]),[['usage_limit',81*60000],['usage_limit',30*60000]]);
}));

test('falhas do serviço são repetidas um número limitado de vezes',options,()=>withControl(async({control,execution,waits,failing,state})=>{
  assert.equal(await control.run(execution.id,failing(service(),service())),'concluída');
  await assert.rejects(control.run(execution.id,failing(service(),service(),service(),service())),/timeout/);
  assert.deepEqual(waits,[30000,120000,30000,120000,600000]);assert.equal((await state()).status,'running');
}));

test('modelo divergente invalida a execução sem nova tentativa',options,()=>withControl(async({control,execution,state,failing,waits})=>{
  await assert.rejects(control.run(execution.id,failing(new CallError('invalidated','model_mismatch'))),/model_mismatch/);
  assert.equal((await state()).status,'invalidated');assert.equal((await state()).status_reason,'model_mismatch');assert.deepEqual(waits,[]);
  await assert.rejects(control.pause(execution.id,'usage_limit',new Date()),/não está em andamento/);
}));

test('outros erros não viram pausa',options,()=>withControl(async({control,execution,pauses,failing})=>{
  await assert.rejects(control.run(execution.id,failing(new Error('defeito no código'))),/defeito/);
  assert.deepEqual(await pauses(),[]);
}));
