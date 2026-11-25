import {useState} from 'react';
import {Link,useParams,useSearchParams} from 'react-router-dom';
import {useResearch} from '../hooks/useResearch';
import {experiment} from '../services/experiment.service';
import {date} from '../utils/research';
import {ROUND_LABELS,number} from '../utils/experiment';
import Button from '../components/Button';
import Card from '../components/Card';
import ErrorMessage from '../components/ErrorMessage';
import ExperimentReference from '../components/ExperimentReference';
import ExperimentRound from '../components/ExperimentRound';
import ExperimentRoundForm from '../components/ExperimentRoundForm';
import Loading from '../components/Loading';

const state=round=>round.finished ? 'Encerrada' : round.missing_judges.length ? `Aguardando ${round.missing_judges.join(', ')}` : `${round.to_discuss} a discutir`;

export default function ExperimentJudgementPage() {
  const {projectId}=useParams(),base=`/projects/${projectId}`,[params,setParams]=useSearchParams();
  const project=useResearch(base),sets=useResearch(`${base}/segment-sets`,false,experiment),references=useResearch(`${base}/references`,false,experiment);
  const executions=useResearch(`${base}/executions`,false,experiment),rounds=useResearch(`${base}/judgement-rounds`,false,experiment);
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[created,setCreated]=useState(0);
  async function act(work) {
    setBusy(true);setError('');
    try{const result=await work();references.reload();rounds.reload();return result;}catch(cause){setError(cause.message);return null;}finally{setBusy(false);}
  }
  if(project.loading && !project.data)return <Loading>Carregando projeto…</Loading>;
  if(!project.data)return <ErrorMessage>{project.error}</ErrorMessage>;
  const round=rounds.data?.find(item=>item.id===params.get('round')),ready=sets.data && references.data && executions.data;
  const create=input=>act(async()=>{const result=await experiment.post(`${base}/judgement-rounds`,input);setCreated(value=>value+1);setParams({round:result.id});});
  return <div className="page-stack">
    <div className="page-heading"><div><Link className="back-link" to={`/admin/projects/${projectId}`}>← {project.data.name}</Link><h1>Avaliação humana</h1>
      <p>Feche o gabarito, distribua as planilhas e registre as decisões. Os avaliadores trabalham fora da aplicação.</p></div></div>
    <ErrorMessage>{error ? <span className="preserve-text">{error}</span> : rounds.error || references.error || executions.error || sets.error}</ErrorMessage>
    {!ready ? <Loading>Carregando avaliação…</Loading> : <>
      <ExperimentReference projectId={projectId} sets={sets.data} references={references.data} executions={executions.data} busy={busy} act={act}/>
      <Card><div className="section-heading"><h2>Rodadas de julgamento</h2><span>{rounds.data?.length ?? 0}</span></div>
        {!rounds.data?.length ? <p className="muted">Nenhuma rodada criada.</p> : <div className="table-scroll"><table><thead><tr><th>Rodada</th><th>Tipo</th><th>Itens</th><th>Estado</th><th>Criada em</th><th><span className="sr-only">Ação</span></th></tr></thead>
          <tbody>{rounds.data.map(item=><tr key={item.id}><td>{item.name}</td><td>{ROUND_LABELS[item.kind]}</td><td>{number(item.items)}</td><td>{state(item)}</td><td>{date(item.created_at)}</td>
            <td><Button variant="secondary" disabled={busy} onClick={()=>setParams({round:item.id})}>Abrir {item.name}</Button></td></tr>)}</tbody></table></div>}
      </Card>
      {round && <ExperimentRound key={round.id} projectId={projectId} round={round} busy={busy} act={act}/>}
      <Card><div className="section-heading"><h2>Nova rodada</h2></div><ExperimentRoundForm key={created} executions={executions.data} busy={busy} onCreate={create}/></Card>
    </>}
  </div>;
}
