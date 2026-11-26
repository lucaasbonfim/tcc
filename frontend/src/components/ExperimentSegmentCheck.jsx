import {useState} from 'react';
import {useResearch} from '../hooks/useResearch';
import {experiment} from '../services/experiment.service';
import {date} from '../utils/research';
import Button from './Button';
import Card from './Card';
import ErrorMessage from './ErrorMessage';

const QUESTIONS={fiel:'texto',limites:'limites',origem:'origem'};

// Conferência por amostra: a planilha é respondida fora da aplicação.
export default function ExperimentSegmentCheck({set,projectId,busy,act}) {
  const base=`/projects/${projectId}/segment-sets/${set.id}/check`,{data,error,loading,reload}=useResearch(base,null,experiment);
  const [sample,setSample]=useState(''),[file,setFile]=useState(null),editable=set.status==='draft';
  // `act` mostra o conjunto devolvido; a conferência não o altera.
  const run=work=>act(async()=>{await work();reload();return set;});
  if(loading && !data)return null;
  if(!data && !editable)return null;
  return <Card><div className="section-heading"><div><h2>Conferência por amostra</h2><p>O especialista compara os segmentos sorteados com o documento de requisitos, em planilha.</p></div></div>
    <ErrorMessage>{error}</ErrorMessage>
    {!data && <form className="research-form" onSubmit={event=>{event.preventDefault();run(()=>experiment.post(base,{sample:Number(sample)}));}}>
      <label>Tamanho da amostra (de {set.segments.length})<input type="number" required min={1} max={set.segments.length} disabled={busy} value={sample} onChange={event=>setSample(event.target.value)}/></label>
      <Button type="submit" variant="secondary" disabled={busy || !sample}>Sortear amostra</Button>
      <small>O sorteio não pode ser refeito. Depois dele, o conjunto só é congelado com a conferência aprovada.</small></form>}
    {data && <>
      <p>{data.segments.length} de {data.population} segmentos, sorteados em {date(data.created_at)}.</p>
      {!data.answered_at && <form className="research-form" onSubmit={event=>{event.preventDefault();run(async()=>{await experiment.upload(`${base}/answers`,file);setFile(null);});}}>
        <Button variant="secondary" disabled={busy} onClick={()=>run(()=>experiment.download(`${base}/workbook.xlsx`,'conferencia-segmentos.xlsx'))}>Baixar planilha de conferência</Button>
        <label>Planilha de conferência respondida<input type="file" accept=".xlsx" required disabled={busy} onChange={event=>setFile(event.target.files[0] ?? null)}/></label>
        <Button type="submit" disabled={busy || !file}>Importar conferência</Button></form>}
      {data.answered_at && !data.rejected.length && <p className="notice compact">Conferência aprovada em {date(data.answered_at)}.</p>}
      {data.rejected.length>0 && <div className="notice compact"><strong>Corrija o arquivo e importe uma nova versão.</strong>
        <ul>{data.rejected.map(item=><li key={item.segment}>{item.segment} ({Object.keys(QUESTIONS).filter(key=>item[key]==='Não').map(key=>QUESTIONS[key]).join(', ')}): {item.observacao}</li>)}</ul></div>}
    </>}
  </Card>;
}
