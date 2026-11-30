import {AGENT_NAMES,STAGE_NAMES,TASK_NAMES,duration,money,number} from '../utils/experiment';
import {date} from '../utils/research';
import Card from './Card';

const COLUMNS=[['calls','Chamadas'],['input_tokens','Entrada'],['output_tokens','Saída'],['cache_read_tokens','Cache lido'],['cache_write_5m_tokens','Cache 5 min'],['cache_write_1h_tokens','Cache 1 h']];
const Usage=({rows,first})=><div className="table-scroll"><table><thead><tr><th>{first}</th>{COLUMNS.map(([key,label])=><th key={key}>{label}</th>)}<th>Custo equivalente</th></tr></thead>
  <tbody>{rows.map(([name,usage])=><tr key={name}><td>{name}</td>{COLUMNS.map(([key])=><td key={key}>{number(usage[key])}</td>)}<td>{money(usage.equivalent_cost)}</td></tr>)}</tbody></table></div>;
const named=(groups,names)=>Object.entries(groups).map(([key,usage])=>[names[key] ?? key,usage]);

export default function ExperimentConsumption({data}) {
  const {time,consumption,calls,pauses}=data,{prices,total}=consumption,auxiliary=Object.entries(consumption.auxiliary);
  return <>
    <Card><div className="section-heading"><div><h2>Tempo</h2><p>Soma dos passos concluídos, sem pausas e sem a preparação do ambiente.</p></div><strong>{duration(time.processing_ms)}</strong></div>
      <dl className="preparation-summary">{Object.entries(time.stages_ms).map(([stage,value])=><div key={stage}><dt>{STAGE_NAMES[stage] ?? stage}</dt><dd>{duration(value)}</dd></div>)}
        <div><dt>Chamadas ao modelo</dt><dd>{duration(time.model_calls_ms)}</dd></div><div><dt>Espera por falha do serviço (excluída)</dt><dd>{duration(time.service_retry_wait_ms)}</dd></div>
        <div><dt>Pausas por limite de uso (excluídas)</dt><dd>{time.pauses.usage_limit.count} · {duration(time.pauses.usage_limit.duration_ms)}</dd></div>
        <div><dt>Pausas por falha (excluídas)</dt><dd>{time.pauses.service_failure.count} · {duration(time.pauses.service_failure.duration_ms)}</dd></div></dl>
      {pauses.some(item=>!item.finished_at) && <p className="notice compact">Execução pausada desde {date(pauses.find(item=>!item.finished_at).started_at)}.</p>}
    </Card>
    <Card><div className="section-heading"><div><h2>Consumo</h2><p>O custo equivalente usa as tarifas da API consultadas em {prices.consulted_at}; a execução usa a assinatura.</p></div></div>
      <Usage first="Agente" rows={[...named(consumption.by_agent,AGENT_NAMES),['Total',total]]}/>
      <h3 className="mt-4">Por tarefa</h3><Usage first="Tarefa" rows={named(consumption.by_task,TASK_NAMES)}/>
      {auxiliary.length>0 && <><h3 className="mt-4">Chamadas auxiliares</h3><Usage first="Modelo" rows={auxiliary}/></>}
    </Card>
    <Card><div className="section-heading"><h2>Chamadas</h2><span>{calls.length}</span></div>
      {!calls.length ? <p className="muted">Nenhuma chamada registrada.</p> : <div className="table-scroll"><table><thead><tr><th>Início</th><th>Agente</th><th>Tarefa</th><th>Estado</th><th>Duração</th><th>Modelo</th><th>Correções de formato</th><th>Compactações</th></tr></thead>
        <tbody>{calls.map(call=><tr key={call.id}><td>{date(call.started_at)}</td><td>{AGENT_NAMES[call.agent]}</td><td>{TASK_NAMES[call.task] ?? call.task}{call.corrects_call_id && <small>Correção</small>}</td>
          <td>{call.status==='completed' ? 'Concluída' : call.status==='running' ? 'Em andamento' : `Falhou (${call.failure})`}</td><td>{duration(call.elapsed_ms===null ? null : Number(call.elapsed_ms))}</td>
          <td>{call.response_models?.join(', ') ?? '—'}</td><td>{call.format_corrections}</td><td>{call.compactions ?? '—'}</td></tr>)}</tbody></table></div>}
    </Card>
  </>;
}
