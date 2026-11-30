import {CLAUDE_MODEL} from './arguments.js';

const SYNTHETIC='<synthetic>';
const tokens=(usage={})=>({input:usage.input_tokens ?? 0,output:usage.output_tokens ?? 0,
  cache_read:usage.cache_read_input_tokens ?? 0,cache_creation:usage.cache_creation_input_tokens ?? 0,
  cache_creation_1h:usage.cache_creation?.ephemeral_1h_input_tokens ?? 0});

const iso=seconds=>seconds ? new Date(seconds*1000).toISOString() : null;
const windowsOf=info=>Object.fromEntries(Object.entries(info.unifiedWindows ?? {}).filter(([,value])=>value && typeof value==='object')
  .map(([name,value])=>[name,{utilization:value.utilization ?? null,resets_at:iso(value.resetsAt)}]));

function parseLines(stdout) {
  const events=[];let invalid=0;
  for(const line of stdout.split('\n')) {
    if(!line.trim())continue;
    try{events.push(JSON.parse(line));}catch{invalid++;}
  }
  return {events,invalid};
}

// Pareia cada uso de ferramenta com a observação devolvida ao agente.
function toolUses(events) {
  const blocks=type=>events.filter(event=>event.type===type && !event.parent_tool_use_id)
    .flatMap(event=>Array.isArray(event.message?.content) ? event.message.content : []);
  const results=new Map(blocks('user').filter(block=>block.type==='tool_result').map(block=>[block.tool_use_id,block]));
  return blocks('assistant').filter(block=>block.type==='tool_use').map(block=>{
    const result=results.get(block.id),content=result?.content;
    return {tool:block.name,input:block.input,failed:result?.is_error===true,
      message:result?.is_error ? (typeof content==='string' ? content : JSON.stringify(content)).slice(0,2000) : null};
  });
}

function failureOf({result,responseModels,rateLimit,retries}) {
  if(rateLimit?.status==='rejected')return 'usage_limit';
  if(rateLimit?.isUsingOverage===true)return 'paid_credits';
  if(!result)return 'process_error';
  if(result.api_error_status===429 || (result.is_error && retries.some(item=>item.error==='rate_limit')))return 'usage_limit';
  if(result.subtype==='error_max_turns')return 'max_turns';
  if(result.subtype==='error_max_structured_output_retries')return 'format_exhausted';
  if(result.is_error && /prompt is too long/i.test(String(result.result ?? '')))return 'context_exceeded';
  if(result.is_error || result.subtype!=='success')return 'process_error';
  if(responseModels.length===0 || responseModels.some(model=>model!==CLAUDE_MODEL))return 'model_mismatch';
  if(result.structured_output===undefined || result.structured_output===null)return 'missing_output';
  return null;
}

// `usage` é só desta chamada. `modelUsage` e o custo são acumulados na sessão quando ela é
// retomada, por isso ficam separados e não devem ser somados entre chamadas.
export function readResult(stdout) {
  const {events,invalid}=parseLines(stdout);
  const of=(type,subtype)=>events.filter(event=>event.type===type && (!subtype || event.subtype===subtype));
  const init=of('system','init')[0],result=of('result').at(-1);
  // Eventos de subagentes trazem parent_tool_use_id e não são a resposta do agente.
  const responseModels=[...new Set(of('assistant').filter(event=>!event.parent_tool_use_id)
    .map(event=>event.message?.model).filter(model=>model && model!==SYNTHETIC))];
  const rateLimit=of('rate_limit_event').at(-1)?.rate_limit_info ?? null;
  const retries=of('system','api_retry').map(event=>({attempt:event.attempt,error:event.error ?? null,delay_ms:event.retry_delay_ms ?? 0}));
  const uses=toolUses(events),formatErrors=uses.filter(use=>use.tool==='StructuredOutput' && use.failed).map(use=>use.message);
  const sessionUsage=result?.modelUsage ?? {};
  return {
    failure:failureOf({result,responseModels,rateLimit,retries}),
    output:result?.structured_output ?? null,
    session_id:result?.session_id ?? init?.session_id ?? null,
    requested_model:CLAUDE_MODEL,
    response_models:responseModels,
    auxiliary_models:Object.keys(sessionUsage).filter(model=>model!==CLAUDE_MODEL),
    claude_code_version:init?.claude_code_version ?? null,
    available_tools:init?.tools ?? [],
    mcp_servers:init?.mcp_servers ?? [],
    usage:tokens(result?.usage),
    session_usage:sessionUsage,
    session_cost_usd:result?.total_cost_usd ?? null,
    duration_ms:result?.duration_ms ?? null,
    duration_api_ms:result?.duration_api_ms ?? null,
    turns:result?.num_turns ?? null,
    compactions:of('system','compact_boundary').length,
    format_errors:formatErrors,
    tool_uses:uses.filter(use=>use.tool!=='StructuredOutput'),
    denied_tools:(result?.permission_denials ?? []).map(item=>({tool:item.tool_name,input:item.tool_input})),
    retries,
    rate_limit:rateLimit && {status:rateLimit.status,type:rateLimit.rateLimitType ?? null,
      resets_at:iso(rateLimit.resetsAt),
      using_credits:rateLimit.isUsingOverage===true,windows:windowsOf(rateLimit)},
    invalid_lines:invalid,
  };
}
