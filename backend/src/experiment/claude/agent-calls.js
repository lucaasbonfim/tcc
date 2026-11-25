import {randomUUID} from 'node:crypto';
import {sha256} from '../../../../shared/execution-protocol.js';
import {assert} from '../../research/shared/errors.js';
import {CLAUDE_MODEL} from './arguments.js';
import {MAX_FORMAT_CORRECTIONS} from './environment.js';

export const AGENTS=Object.freeze(['agent1','agent2','agent3','agent4','central']);
const IMPEDIMENTS=new Set(['context_exceeded','max_turns']),INVALIDATING=new Set(['model_mismatch','paid_credits']);

export class CallError extends Error {
  constructor(kind,failure,details={}) {super(`Chamada ao modelo interrompida: ${failure}.`);Object.assign(this,{kind,failure,...details});}
}

// Uso acumulado da sessão menos o já registrado: só os modelos auxiliares, nesta chamada.
export function auxiliaryUsage(current={},previous={}) {
  const result={};
  for(const [model,usage] of Object.entries(current)) {
    if(model===CLAUDE_MODEL)continue;
    const delta={};
    for(const key of ['inputTokens','outputTokens','cacheReadInputTokens','cacheCreationInputTokens'])delta[key]=(usage[key] ?? 0)-(previous[model]?.[key] ?? 0);
    if(Object.values(delta).some(value=>value>0))result[model]=delta;
  }
  return result;
}

const correctionPrompt=errors=>['A saída anterior obedece ao esquema JSON, mas foi recusada pela validação da aplicação. Corrija somente os problemas abaixo e envie a saída completa novamente.',
  ...errors.map(error=>`- ${error}`)].join('\n');

export function createAgentCalls({pool,store,client,workspaces}) {
  async function openSession(executionId,agent,{instructions,effort}) {
    assert(AGENTS.includes(agent),'Agente desconhecido.',422);
    const file=await workspaces.instructions(instructions);
    await pool.query(`INSERT INTO experiment.agent_sessions(id,execution_id,agent,claude_session_id,instructions_sha256,effort) VALUES($1,$2,$3,$4,$5,$6)
      ON CONFLICT(execution_id,agent) DO NOTHING`,[randomUUID(),executionId,agent,randomUUID(),file.sha256,effort]);
    const row=(await pool.query('SELECT * FROM experiment.agent_sessions WHERE execution_id=$1 AND agent=$2',[executionId,agent])).rows[0];
    assert(row.instructions_sha256===file.sha256 && row.effort===effort,'A sessão do agente foi aberta com outras instruções.',409);
    return {...row,instructionsFile:file.file};
  }

  async function attempt(session,{task,files,prompt,schema,maxTurns,timeoutMs,corrects,formatCorrections},signal) {
    const callId=randomUUID(),{directory,manifest}=await workspaces.prepare(session.id,files);
    const input=await store.put({prompt,files});
    const current=(await pool.query('SELECT * FROM experiment.agent_sessions WHERE id=$1',[session.id])).rows[0];
    // Sem nenhuma resposta anterior não há o que retomar: usa uma sessão nova do modelo.
    const claudeSession=current.established ? current.claude_session_id : randomUUID();
    const previous=(await pool.query('SELECT session_usage FROM experiment.agent_calls WHERE session_id=$1 AND session_usage IS NOT NULL ORDER BY sequence DESC LIMIT 1',[session.id])).rows[0]?.session_usage;
    await pool.query('UPDATE experiment.agent_sessions SET claude_session_id=$2 WHERE id=$1',[session.id,claudeSession]);
    await pool.query(`INSERT INTO experiment.agent_calls(id,session_id,sequence,task,corrects_call_id,manifest,input,schema_sha256)
      SELECT $1,$2,COALESCE(max(sequence),0)+1,$3,$4,$5,$6,$7 FROM experiment.agent_calls WHERE session_id=$2`,
    [callId,session.id,task,corrects ?? null,JSON.stringify(manifest),input,sha256(schema)]);
    let read;
    try {
      read=await client({workspace:directory,prompt,schema,systemPromptFile:session.instructionsFile,effort:session.effort,maxTurns,timeoutMs,
        sessionId:claudeSession,resume:current.established,formatCorrections,signal});
    }catch(error) {
      await pool.query("UPDATE experiment.agent_calls SET status='failed',failure='process_error',finished_at=now() WHERE id=$1",[callId]);
      throw error;
    }
    return {callId,read,previous:current.established ? previous : undefined};
  }

  async function record(session,{callId,read,previous},failure) {
    const output=read.output===null ? null : await store.put(read.output),trajectory=await store.put(Buffer.from(read.stdout,'utf8'),'application/x-ndjson');
    await pool.query(`UPDATE experiment.agent_calls SET status=$2,failure=$3,output=$4,trajectory=$5,format_corrections=$6,claude_code_version=$7,response_models=$8,auxiliary_models=$9,
      input_tokens=$10,output_tokens=$11,cache_read_tokens=$12,cache_creation_tokens=$13,session_usage=$14,auxiliary_usage=$15,compactions=$16,retry_wait_ms=$17,rate_limit=$18,
      finished_at=now(),elapsed_ms=$19,cache_creation_1h_tokens=$20 WHERE id=$1`,
    [callId,failure ? 'failed' : 'completed',failure,output,trajectory,read.format_errors.length,read.claude_code_version,read.response_models,read.auxiliary_models,
      read.usage.input,read.usage.output,read.usage.cache_read,read.usage.cache_creation,read.session_usage,auxiliaryUsage(read.session_usage,previous),read.compactions,
      read.retries.reduce((total,item)=>total+item.delay_ms,0),read.rate_limit,read.elapsed_ms,read.usage.cache_creation_1h ?? null]);
    if(!read.failure)await pool.query('UPDATE experiment.agent_sessions SET established=true WHERE id=$1',[session.id]);
  }

  // A soma das correções de formato, feitas pelo Claude Code ou pedidas pela aplicação, respeita o limite por chamada.
  async function call(session,request,{signal,validate=()=>[]}={}) {
    let corrections=0,corrects=null,current=request;
    for(;;) {
      const made=await attempt(session,{...current,corrects,formatCorrections:MAX_FORMAT_CORRECTIONS-corrections},signal),{read,callId}=made;
      const problems=read.failure ? [] : validate(read.output,read);
      const failure=read.failure ?? (problems.length ? 'invalid_content' : null);
      await record(session,made,failure);
      corrections+=read.format_errors.length;
      if(!failure)return {outcome:'valid',output:read.output,call_id:callId,format_corrections:corrections};
      if(failure==='cancelled')throw signal?.reason ?? new CallError('cancelled',failure);
      if(failure==='usage_limit')throw new CallError('usage_limit',failure,{resumeAfter:read.rate_limit?.resets_at ?? null});
      if(INVALIDATING.has(failure))throw new CallError('invalidated',failure);
      if(IMPEDIMENTS.has(failure))return {outcome:'impediment',failure,call_id:callId,format_corrections:corrections};
      if(failure==='format_exhausted' || (failure==='invalid_content' && corrections>=MAX_FORMAT_CORRECTIONS))
        return {outcome:'structural_failure',errors:problems.length ? problems : read.format_errors,call_id:callId,format_corrections:corrections};
      if(failure!=='invalid_content')throw new CallError('service_failure',failure);
      corrections++;corrects=callId;current={...request,prompt:correctionPrompt(problems)};
    }
  }
  return {openSession,call};
}
