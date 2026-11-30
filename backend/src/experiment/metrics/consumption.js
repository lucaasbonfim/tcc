import {readFileSync} from 'node:fs';

export const PRICES=Object.freeze(JSON.parse(readFileSync(new URL('./prices.json',import.meta.url),'utf8')));
const KEYS=['input_tokens','output_tokens','cache_read_tokens','cache_write_5m_tokens','cache_write_1h_tokens'];
const empty=()=>({calls:0,failed_calls:0,format_corrections:0,compactions:0,...Object.fromEntries(KEYS.map(key=>[key,0]))});

// Chamada sem resposta não informa consumo: é contada, e não estimada.
function add(target,call) {
  target.calls++;if(call.status==='failed')target.failed_calls++;
  target.format_corrections+=call.format_corrections+(call.corrects_call_id ? 1 : 0);target.compactions+=call.compactions ?? 0;
  const write=Number(call.cache_creation_tokens ?? 0),hour=Number(call.cache_creation_1h_tokens ?? 0);
  target.input_tokens+=Number(call.input_tokens ?? 0);target.output_tokens+=Number(call.output_tokens ?? 0);target.cache_read_tokens+=Number(call.cache_read_tokens ?? 0);
  target.cache_write_1h_tokens+=hour;target.cache_write_5m_tokens+=Math.max(0,write-hour);
  return target;
}
// Custo equivalente pelas tarifas da API: cada categoria multiplicada pelo preço por milhão.
export function equivalentCost(usage,price) {
  if(!price)return null;
  const parts={input:usage.input_tokens*price.input,output:usage.output_tokens*price.output,cache_read:usage.cache_read_tokens*price.cache_read,
    cache_write_5m:usage.cache_write_5m_tokens*price.cache_write_5m,cache_write_1h:usage.cache_write_1h_tokens*price.cache_write_1h};
  return Math.round(Object.values(parts).reduce((sum,value)=>sum+value,0))/1e6;
}

export function consumption(calls,{model,prices=PRICES}) {
  const total=empty(),groups=new Map();
  for(const call of calls) {
    add(total,call);
    for(const [kind,name] of [['agent',call.agent],['task',call.task],['agent_task',`${call.agent}/${call.task}`]]) {
      const key=`${kind}:${name}`;groups.set(key,add(groups.get(key) ?? empty(),call));
    }
  }
  const price=prices.models[model],of=kind=>Object.fromEntries([...groups].filter(([key])=>key.startsWith(`${kind}:`))
    .map(([key,usage])=>[key.slice(kind.length+1),{...usage,equivalent_cost:equivalentCost(usage,price)}]));
  // Chamadas do próprio Claude Code a outros modelos ficam separadas e fora dos totais.
  const auxiliary={};
  for(const call of calls)for(const [name,usage] of Object.entries(call.auxiliary_usage ?? {})) {
    const target=auxiliary[name] ??= {calls:0,input_tokens:0,output_tokens:0,cache_read_tokens:0,cache_write_5m_tokens:0,cache_write_1h_tokens:0};
    target.calls++;target.input_tokens+=usage.inputTokens ?? 0;target.output_tokens+=usage.outputTokens ?? 0;target.cache_read_tokens+=usage.cacheReadInputTokens ?? 0;target.cache_write_5m_tokens+=usage.cacheCreationInputTokens ?? 0;
  }
  return {total:{...total,equivalent_cost:equivalentCost(total,price)},by_agent:of('agent'),by_task:of('task'),by_agent_task:of('agent_task'),
    auxiliary:Object.fromEntries(Object.entries(auxiliary).map(([name,usage])=>[name,{...usage,equivalent_cost:equivalentCost(usage,prices.models[name])}])),
    prices:{currency:prices.currency,unit:prices.unit,source:prices.source,consulted_at:prices.consulted_at,model:price ?? null}};
}
