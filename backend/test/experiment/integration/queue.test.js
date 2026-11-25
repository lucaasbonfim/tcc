import test from 'node:test';
import assert from 'node:assert/strict';
import {createExecutionFixture,databaseUrl,withExperiment} from '../../../test-support/experiment-database.js';
import {createPauseControl} from '../../../src/experiment/execution/pauses.js';
import {createQueue} from '../../../src/experiment/execution/queue.js';

const options={skip:!databaseUrl};
const withQueue=action=>withExperiment(async context=>{
  const {pool}=context;
  await pool.query("UPDATE experiment.executions SET status='cancelled' WHERE status IN ('pending','running','paused')");
  const first=await createExecutionFixture(context),second=await createExecutionFixture(context),ran=[];
  await pool.query("UPDATE experiment.executions SET status='pending',started_at=NULL WHERE id=ANY($1)",[[first.id,second.id]]);
  const set=(id,status,extra='')=>pool.query(`UPDATE experiment.executions SET status=$2${extra} WHERE id=$1`,[id,status]);
  const queue=createQueue({pool,pauses:createPauseControl({pool}),run:async(id,{signal})=>{ran.push(id);await set(id,'running');await context.during?.(id,signal);await set(id,'completed');}});
  return action({...context,queue,first,second,ran,set,context});
});

test('processa uma execução por vez, na ordem, e para quando não há mais',options,()=>withQueue(async({queue,first,second,ran,context})=>{
  let inside=null;
  context.during=async()=>{inside ??= await queue.processOne();};
  assert.equal((await queue.processOne()).id,first.id);assert.equal(inside,null);
  assert.equal((await queue.processOne()).id,second.id);assert.equal(await queue.processOne(),null);
  assert.deepEqual(ran,[first.id,second.id]);
}));

test('execução iniciada tem prioridade e a pausada espera o prazo',options,()=>withQueue(async({queue,first,second,set,pool})=>{
  await set(second.id,'running');assert.equal(await queue.next(),second.id);
  await pool.query("UPDATE experiment.executions SET status='paused',resume_after=now()+interval '1 hour' WHERE id=$1",[second.id]);
  assert.equal(await queue.next(),null);
  await pool.query("UPDATE experiment.executions SET resume_after=now()-interval '1 second' WHERE id=$1",[second.id]);
  assert.equal(await queue.next(),second.id);
  assert.equal((await pool.query('SELECT status FROM experiment.executions WHERE id=$1',[second.id])).rows[0].status,'running');
  assert.ok(first.id);
}));

test('cancelamento alcança a chamada em andamento e falha não derruba a fila',options,()=>withQueue(async({queue,first,second,context,pool})=>{
  context.during=async(id,signal)=>{
    if(id!==first.id)throw new Error('defeito');
    assert.equal(await queue.cancel(id),true);
    await new Promise((_,reject)=>{signal.addEventListener('abort',()=>reject(signal.reason));});
  };
  const cancelled=await queue.processOne();
  assert.deepEqual([cancelled.id,cancelled.outcome,cancelled.error],[first.id,'interrupted','Execução cancelada.']);
  assert.equal((await pool.query('SELECT status FROM experiment.executions WHERE id=$1',[first.id])).rows[0].status,'cancelled');
  assert.equal((await queue.processOne()).error,'defeito');
  await pool.query("UPDATE experiment.executions SET status='failed' WHERE id=$1",[second.id]);
  assert.equal(await queue.retry(second.id),true);assert.equal(await queue.retry(second.id),false);assert.equal(await queue.next(),second.id);
  assert.equal(await queue.cancel(first.id),false);assert.equal(await queue.cancel(second.id),true);
}));
