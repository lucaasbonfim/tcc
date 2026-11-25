import {useState} from 'react';
import {experiment} from '../services/experiment.service';
import {date} from '../utils/research';
import {REFERENCE_LABELS} from '../utils/experiment';
import Button from './Button';
import Card from './Card';

function Kind({kind,status,started,finished,base,busy,act}) {
  const [file,setFile]=useState(null),path=`${base}/template.xlsx`,send=action=>event=>{event.preventDefault();act(async()=>{await experiment.upload(`${base}/${action}`,file);setFile(null);});};
  const upload=(action,label,disabled)=><form className="research-form" onSubmit={send(action)}>
    <label>{action==='commitment' ? 'Planilha final' : 'A mesma planilha que foi fechada'}: {REFERENCE_LABELS[kind]}<input key={status?.items ?? 'nova'} type="file" accept=".xlsx" required disabled={busy} onChange={event=>setFile(event.target.files[0] ?? null)}/></label>
    <Button type="submit" variant="secondary" disabled={busy || !file || disabled}>{label}</Button></form>;
  return <section className="review-item"><div className="section-heading"><h3>{REFERENCE_LABELS[kind]}</h3><span>{!status ? 'Não fechado' : status.items ? `${status.items} itens importados` : 'Fechado'}</span></div>
    {status && <p className="muted">Fechado em {date(status.registered_at)}. Hash: <code className="artifact-path">{status.sha256}</code></p>}
    {!status && (started ? <p className="notice compact">Uma execução já começou, e este gabarito não pode mais ser fechado.</p> : <>
      <div className="inline-actions"><Button variant="secondary" disabled={busy} onClick={()=>act(()=>experiment.download(path,`gabarito-${kind}.xlsx`))}>Baixar modelo</Button></div>
      {upload('commitment','Fechar gabarito',false)}</>)}
    {status && !status.items && (finished ? upload('content','Importar gabarito',false) : <p className="muted">Será importado depois de encerradas todas as execuções.</p>)}
  </section>;
}

export default function ExperimentReference({projectId,sets,references,executions,busy,act}) {
  const frozen=sets.filter(set=>set.status==='frozen'),[setId,setSetId]=useState(frozen[0]?.id ?? '');
  const started=executions.some(item=>item.started_at),finished=executions.some(item=>item.status==='completed') && !executions.some(item=>['pending','running','paused'].includes(item.status));
  return <Card><div className="section-heading"><div><h2>Gabarito</h2><p>Antes das execuções, a aplicação confere a planilha e guarda só o hash. Depois, importa exatamente o mesmo arquivo.</p></div></div>
    {!frozen.length ? <p className="muted">Congele um conjunto de segmentos para gerar os modelos.</p> : <>
      <div className="research-form"><label>Conjunto de segmentos do gabarito<select disabled={busy} value={setId} onChange={event=>setSetId(event.target.value)}>{frozen.map(set=><option key={set.id} value={set.id}>Versão {set.version} · {set.document_name}</option>)}</select></label></div>
      {Object.keys(REFERENCE_LABELS).map(kind=><Kind key={kind} kind={kind} status={references.find(item=>item.kind===kind)} started={started} finished={finished} busy={busy} act={act}
        base={`/projects/${projectId}/references/${kind}/segment-sets/${setId}`}/>)}</>}
  </Card>;
}
