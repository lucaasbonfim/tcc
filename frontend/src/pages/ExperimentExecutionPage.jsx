import {useState} from 'react';
import {Link,useNavigate,useParams,useSearchParams} from 'react-router-dom';
import {useResearch} from '../hooks/useResearch';
import {experiment} from '../services/experiment.service';
import {date} from '../utils/research';
import {CASE_LABELS,CONFIGURATION_LABELS,EFFORT_LABELS,FINDING_LABELS,SYSTEM_LABELS,VERDICT_LABELS,duration,isOpen,money} from '../utils/experiment';
import Button from '../components/Button';
import Card from '../components/Card';
import ErrorMessage from '../components/ErrorMessage';
import ExperimentCase from '../components/ExperimentCase';
import ExperimentConsumption from '../components/ExperimentConsumption';
import Loading from '../components/Loading';
import ResearchStatus from '../components/ResearchStatus';

const VIEWS=[['overview','Resumo'],['findings','Apontamentos'],['cases','Casos e testes'],['consumption','Tempo e consumo']];
const count=(items,key)=>Object.entries(items.reduce((total,item)=>({...total,[item[key]]:(total[item[key]] ?? 0)+1}),{}));
const Counts=({entries,labels})=>entries.length ? <dl className="result-counts">{entries.map(([key,value])=><div key={key}><dt>{labels[key] ?? key}</dt><dd>{value}</dd></div>)}</dl> : <p className="muted">Nada registrado ainda.</p>;

function Overview({data}) {
  const {execution}=data,{settings}=execution,last=data.steps.at(-1);
  return <>
    <Card><div className="section-heading"><h2>Casos</h2><span>{data.cases.length}</span></div><Counts entries={count(data.cases,'status')} labels={CASE_LABELS}/></Card>
    <Card><div className="section-heading"><h2>Classificação final</h2></div><Counts entries={count(data.cases.filter(item=>item.classification),'classification')} labels={VERDICT_LABELS}/></Card>
    <Card><div className="section-heading"><h2>Configuração congelada</h2></div>
      <dl className="preparation-summary">
        <div><dt>Commit</dt><dd><code>{execution.commit_sha}</code></dd></div><div><dt>Segmentos (versão {execution.segment_set_version})</dt><dd><code>{execution.segment_set_sha256}</code></dd></div>
        <div><dt>Modelo e esforço</dt><dd>{settings.model} · {EFFORT_LABELS[settings.effort]}</dd></div><div><dt>Claude Code</dt><dd>{settings.claude_code_version}</dd></div>
        <div><dt>Rodadas de revisão e ciclos</dt><dd>{settings.review_rounds} e {settings.correction_cycles}</dd></div><div><dt>Segmentos e unidades recuperados</dt><dd>{settings.retrieval.requirements} e {settings.retrieval.code}</dd></div>
        <div><dt>Commit da aplicação</dt><dd>{settings.application ? <><code>{settings.application.commit}</code>{settings.application.modified && ' (com alterações não registradas)'}</> : '—'}</dd></div>
        <div><dt>Embeddings</dt><dd>{settings.retrieval.embedding_model}</dd></div><div><dt>Hash da configuração</dt><dd><code>{execution.settings_sha256}</code></dd></div>
      </dl></Card>
    <Card><div className="section-heading"><h2>Passos concluídos</h2><span>{data.steps.length}</span></div>
      {!last ? <p className="muted">Nenhum passo concluído.</p> : <details><summary>Último: <code>{last.key}</code> em {date(last.finished_at)}</summary><div className="table-scroll"><table><thead><tr><th>Passo</th><th>Início</th><th>Duração</th></tr></thead>
        <tbody>{data.steps.map(step=><tr key={step.key}><td><code>{step.key}</code></td><td>{date(step.started_at)}</td><td>{duration(new Date(step.finished_at)-new Date(step.started_at))}</td></tr>)}</tbody></table></div></details>}
    </Card>
  </>;
}
const Findings=({data})=><>
  <Card><div className="section-heading"><h2>Problemas apontados</h2><span>{data.findings.length}</span></div>
    {!data.findings.length ? <p className="muted">Nenhum problema apontado.</p> : data.findings.map(item=><section className="review-item" key={item.id}><span className="item-code">{item.segments.join(', ')}</span><h3>{FINDING_LABELS[item.kind]}</h3><p>{item.description}</p><p className="muted">{item.justification}</p></section>)}</Card>
  <Card><div className="section-heading"><h2>Dúvidas registradas</h2><span>{data.doubts.length}</span></div>
    {!data.doubts.length ? <p className="muted">Nenhuma dúvida.</p> : <ul>{data.doubts.map(item=><li key={item.id}>{item.segments.length>0 && <span className="item-code">{item.segments.join(', ')} </span>}{item.description}</li>)}</ul>}</Card>
</>;
function Cases({data,selected,onSelect}) {
  const item=data.cases.find(value=>value.code===selected) ?? data.cases[0];
  if(!item)return <Card><p className="muted">Nenhum caso elaborado ainda.</p></Card>;
  return <Card><div className="experiment-cases"><nav className="review-item-list" aria-label="Casos">{data.cases.map(value=><a key={value.id} href={`?view=cases&case=${value.code}`} aria-current={value.id===item.id ? 'true' : undefined}
    onClick={event=>{event.preventDefault();onSelect(value.code);}}><span className="item-code">{value.code}</span><strong>{data.versions.filter(version=>version.case_id===value.id).at(-1)?.content.titulo}</strong><small>{CASE_LABELS[value.status]}{value.classification && ` · ${VERDICT_LABELS[value.classification]}`}</small></a>)}</nav>
    <ExperimentCase key={item.id} data={data} item={item}/></div></Card>;
}

export default function ExperimentExecutionPage() {
  const {projectId,executionId}=useParams(),path=`/projects/${projectId}/executions/${executionId}`;
  const {data,error,loading,reload}=useResearch(path,value=>isOpen(value.execution.status),experiment);
  const navigate=useNavigate(),[params,setParams]=useSearchParams(),[busy,setBusy]=useState(false),[actionError,setActionError]=useState(''),[confirming,setConfirming]=useState(false);
  const view=VIEWS.some(([key])=>key===params.get('view')) ? params.get('view') : 'overview';
  async function act(work) {
    setBusy(true);setActionError('');
    try{await work();setConfirming(false);reload();}catch(cause){setActionError(cause.message);}finally{setBusy(false);}
  }
  if(loading && !data)return <Loading>Carregando execução…</Loading>;
  if(!data)return <ErrorMessage>{error}</ErrorMessage>;
  const {execution}=data;
  return <div className="page-stack">
    <div className="page-heading"><div><Link className="back-link" to={`/admin/projects/${projectId}/executions`}>← Execuções de {execution.project_name}</Link>
      <h1>{CONFIGURATION_LABELS[execution.configuration]}, repetição {execution.repetition}</h1>
      <p>Versão {SYSTEM_LABELS[execution.system_version].toLowerCase()} do sistema · início em {date(execution.started_at)} · {duration(data.time.processing_ms)} de processamento · {money(data.consumption.total.equivalent_cost)}</p></div>
      <div className="heading-actions"><ResearchStatus status={execution.status}/></div></div>
    <ErrorMessage>{actionError || error}</ErrorMessage>
    {execution.status_reason && <p className="notice compact">{execution.status_reason}</p>}
    {execution.status==='paused' && execution.resume_after && <p className="notice compact">Retorno previsto para {date(execution.resume_after)}.</p>}
    {execution.replaces_execution_id && <p className="notice compact">Esta execução refaz <Link to={`/admin/projects/${projectId}/executions/${execution.replaces_execution_id}`}>outra, com o mesmo número de repetição</Link>.</p>}
    {execution.replaced_by && <p className="notice compact">Esta execução foi refeita <Link to={`/admin/projects/${projectId}/executions/${execution.replaced_by}`}>com o mesmo número de repetição</Link> e não entra nas tabelas.</p>}
    <div className="inline-actions">
      <Button variant="secondary" disabled={busy} onClick={()=>act(()=>experiment.download(`${path}/export.json`,`execucao-${executionId}.json`))}>Exportar registros</Button>
      {execution.status==='failed' && <Button disabled={busy} onClick={()=>act(()=>experiment.post(`${path}/retry`))}>Retomar do último passo</Button>}
      {['invalidated','cancelled'].includes(execution.status) && !execution.replaced_by && <Button disabled={busy}
        onClick={()=>act(async()=>{const created=await experiment.post(`${path}/redo`);navigate(`/admin/projects/${projectId}/executions/${created.id}`);})}>Refazer com o mesmo número</Button>}
      {(isOpen(execution.status) || execution.status==='failed') && (confirming ? <><span>Uma execução cancelada não pode ser retomada, só refeita do início.</span><Button disabled={busy} onClick={()=>act(()=>experiment.post(`${path}/cancel`))}>Confirmar cancelamento</Button><Button variant="secondary" disabled={busy} onClick={()=>setConfirming(false)}>Voltar</Button></>
        : <Button variant="secondary" disabled={busy} onClick={()=>setConfirming(true)}>Cancelar execução</Button>)}
    </div>
    <nav className="result-tabs" aria-label="Partes da execução">{VIEWS.map(([key,label])=><button type="button" key={key} className={view===key ? 'selected' : ''} aria-current={view===key ? 'page' : undefined} onClick={()=>setParams({view:key})}>{label}</button>)}</nav>
    {view==='overview' && <Overview data={data}/>}
    {view==='findings' && <Findings data={data}/>}
    {view==='cases' && <Cases data={data} selected={params.get('case')} onSelect={code=>setParams({view:'cases',case:code})}/>}
    {view==='consumption' && <ExperimentConsumption data={data}/>}
  </div>;
}
