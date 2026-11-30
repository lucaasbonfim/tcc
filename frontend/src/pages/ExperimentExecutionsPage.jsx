import {useState} from 'react';
import {Link,useParams} from 'react-router-dom';
import {useResearch} from '../hooks/useResearch';
import {experiment} from '../services/experiment.service';
import {date} from '../utils/research';
import {CONFIGURATION_LABELS,TABLES,isOpen,number} from '../utils/experiment';
import Button from '../components/Button';
import Card from '../components/Card';
import ErrorMessage from '../components/ErrorMessage';
import ExperimentExecutionForm from '../components/ExperimentExecutionForm';
import Loading from '../components/Loading';
import ResearchStatus from '../components/ResearchStatus';

export default function ExperimentExecutionsPage() {
  const {projectId}=useParams(),base=`/projects/${projectId}`;
  const project=useResearch(base),sets=useResearch(`${base}/segment-sets`,null,experiment);
  const executions=useResearch(`${base}/executions`,list=>list.some(item=>isOpen(item.status)),experiment);
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[created,setCreated]=useState(0),[selected,setSelected]=useState(null);
  async function act(work) {
    setBusy(true);setError('');
    try{await work();executions.reload();}catch(cause){setError(cause.message);}finally{setBusy(false);}
  }
  if(project.loading && !project.data)return <Loading>Carregando projeto…</Loading>;
  if(!project.data)return <ErrorMessage>{project.error}</ErrorMessage>;
  const list=executions.data ?? [],finished=list.filter(item=>item.status==='completed'),completed=finished.length>0;
  // Por padrão, entram as concluídas que não foram refeitas; o pesquisador pode desmarcar outras.
  const ids=selected ?? finished.filter(item=>!item.replaced_by).map(item=>item.id),query=`?executions=${ids.join(',')}`;
  return <div className="page-stack">
    <div className="page-heading"><div><Link className="back-link" to={`/admin/projects/${projectId}`}>← {project.data.name}</Link><h1>Execuções</h1>
      <p>Configure as repetições, acompanhe a fila e exporte os dados das questões de pesquisa.</p></div></div>
    <ErrorMessage>{error || executions.error || sets.error}</ErrorMessage>
    <Card><div className="section-heading"><h2>Fila e resultados</h2><span>{list.length}</span></div>
      {!list.length ? <p className="muted">Nenhuma execução criada.</p> : <div className="table-scroll"><table>
        <thead><tr><th>Configuração</th><th>Repetição</th><th>Estado</th><th>Casos</th><th>Último passo</th><th>Criada em</th><th><span className="sr-only">Ação</span></th></tr></thead>
        <tbody>{list.map(item=><tr key={item.id}><td><Link to={`/admin/projects/${projectId}/executions/${item.id}`}>{CONFIGURATION_LABELS[item.configuration]}</Link></td><td>{item.repetition}</td>
          <td><ResearchStatus status={item.status}/>{item.status==='paused' && item.resume_after && <small>Retorna em {date(item.resume_after)}</small>}{item.replaced_by && <small>Refeita</small>}{item.replaces_execution_id && <small>Refaz uma anterior</small>}</td>
          <td>{number(item.finished_cases)} de {number(item.cases)}</td><td>{item.last_step ? <code>{item.last_step}</code> : '—'}</td><td>{date(item.created_at)}</td>
          <td><Link to={`/admin/projects/${projectId}/executions/${item.id}`}>Abrir</Link></td></tr>)}</tbody></table></div>}
    </Card>
    <Card><div className="section-heading"><div><h2>Nova configuração</h2><p>As duas configurações recebem os mesmos limites e entradas.</p></div></div>
      {sets.data ? <ExperimentExecutionForm key={created} project={project.data} sets={sets.data} busy={busy}
        onCreate={input=>act(async()=>{await experiment.post(`${base}/executions`,input);setCreated(value=>value+1);})}/> : <Loading>Carregando entradas…</Loading>}
    </Card>
    <Card><div className="section-heading"><div><h2>Exportar tabelas</h2><p>Reúnem as execuções concluídas marcadas abaixo. A planilha em Excel traz todas as tabelas, uma por aba; os arquivos CSV servem para análise.</p></div></div>
      {completed ? <div className="research-form">
        <fieldset disabled={busy}><legend>Execuções incluídas</legend>{finished.map(item=><label className="checkbox-label" key={item.id}><input type="checkbox" checked={ids.includes(item.id)}
          onChange={event=>setSelected(event.target.checked ? [...ids,item.id] : ids.filter(id=>id!==item.id))}/><span>{CONFIGURATION_LABELS[item.configuration]} · repetição {item.repetition} · {date(item.created_at)}{item.replaced_by ? ' · refeita' : ''}</span></label>)}</fieldset>
        <div className="inline-actions"><Button disabled={busy || !ids.length} onClick={()=>act(()=>experiment.download(`${base}/tables.xlsx${query}`,'tabelas.xlsx'))}>Exportar tudo em Excel</Button>
          <small>{ids.length} de {finished.length} execuções marcadas</small></div>
        <p className="muted">Tabelas separadas, em CSV:</p>
        <div className="inline-actions">{TABLES.map(([name,label])=><Button key={name} variant="secondary" disabled={busy || !ids.length} onClick={()=>act(()=>experiment.download(`${base}/tables/${name}.csv${query}`,`${name}.csv`))}>{label}</Button>)}</div>
      </div> : <p className="muted">Disponível depois da primeira execução concluída.</p>}
    </Card>
  </div>;
}
