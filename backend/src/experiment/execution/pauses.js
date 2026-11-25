import {randomUUID} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {CallError} from '../claude/agent-calls.js';
import {assert,transaction} from '../../research/shared/errors.js';

const MINUTE=60000;
export const PAUSE_POLICY=Object.freeze({usageMarginMs:MINUTE,usageDefaultMs:30*MINUTE,serviceDelaysMs:Object.freeze([30000,2*MINUTE,10*MINUTE])});

// Espera em partes curtas para que o cancelamento seja percebido mesmo em pausas de horas.
async function sleepUntil(time,signal) {
  for(let remaining=time-Date.now();remaining>0;remaining=time-Date.now())await delay(Math.min(remaining,MINUTE),undefined,{signal});
}

export function createPauseControl({pool,policy=PAUSE_POLICY,sleep=sleepUntil,now=()=>Date.now()}) {
  const pause=(executionId,reason,until)=>transaction(pool,async db=>{
    const updated=await db.query("UPDATE experiment.executions SET status='paused',status_reason=$2,resume_after=$3 WHERE id=$1 AND status='running' RETURNING id",[executionId,reason,until]);
    assert(updated.rows.length===1,'A execução não está em andamento.',409);
    await db.query('INSERT INTO experiment.execution_pauses(id,execution_id,reason,started_at,expected_resume) VALUES($1,$2,$3,$4,$5)',[randomUUID(),executionId,reason,new Date(now()),until]);
  });
  const resume=executionId=>transaction(pool,async db=>{
    await db.query('UPDATE experiment.execution_pauses SET finished_at=GREATEST(started_at,$2) WHERE execution_id=$1 AND finished_at IS NULL',[executionId,new Date(now())]);
    const updated=await db.query("UPDATE experiment.executions SET status='running',status_reason=NULL,resume_after=NULL WHERE id=$1 AND status='paused' RETURNING id",[executionId]);
    assert(updated.rows.length===1,'A execução não está pausada.',409);
  });

  // Repete a chamada depois da pausa. Uma execução atendida por outro modelo ou com créditos
  // pagos é invalidada e não continua.
  async function run(executionId,action,{signal}={}) {
    for(let failures=0;;) {
      try{return await action();}
      catch(error) {
        if(!(error instanceof CallError))throw error;
        if(error.kind==='invalidated') {
          await pool.query("UPDATE experiment.executions SET status='invalidated',status_reason=$2,finished_at=now() WHERE id=$1 AND status='running'",[executionId,error.failure]);
          throw error;
        }
        let reason,until;
        if(error.kind==='usage_limit') {
          const reset=Date.parse(error.resumeAfter ?? '');
          reason='usage_limit';until=Number.isFinite(reset) && reset>now() ? reset+policy.usageMarginMs : now()+policy.usageDefaultMs;
        }else if(error.kind==='service_failure' && failures<policy.serviceDelaysMs.length){reason='service_failure';until=now()+policy.serviceDelaysMs[failures++];}
        else throw error;
        await pause(executionId,reason,new Date(until));
        await sleep(until,signal);
        await resume(executionId);
      }
    }
  }
  return {run,pause,resume};
}
