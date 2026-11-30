import {useState} from 'react';
import {experiment} from '../services/experiment.service';
import Button from './Button';
import Card from './Card';
import ExperimentSegmentCheck from './ExperimentSegmentCheck';

const CHECKS={found:'Localizado no documento',not_found:'Não localizado',transcribed:'Transcrito de imagem'};
const missing='não informado';

function Segment({segment,editable,busy,onConfirm}) {
  const [justification,setJustification]=useState('');
  const pending=segment.text_check==='not_found' && !segment.confirmation;
  return <details className="secondary-section" open={pending}>
    <summary><strong>{segment.internal_id}</strong> · {segment.original_id ?? missing} · {segment.kind ?? missing} · {segment.pages.length>1 ? 'páginas' : 'página'} {segment.pages.join(', ')} · {segment.confirmation ? 'Confirmado pelo pesquisador' : CHECKS[segment.text_check]}</summary>
    <p className="preserve-text">{segment.literal_text}</p>
    {segment.confirmation && <p className="notice compact">Justificativa: {segment.confirmation}</p>}
    {pending && editable && <form className="research-form" onSubmit={event=>{event.preventDefault();onConfirm(segment.internal_id,justification);}}>
      <label>Por que este texto é literal?<textarea required maxLength={2000} rows={2} disabled={busy} value={justification} onChange={event=>setJustification(event.target.value)}/></label>
      <Button type="submit" variant="secondary" disabled={busy || !justification.trim()}>Confirmar texto de {segment.internal_id}</Button>
    </form>}
  </details>;
}

export default function ExperimentSegmentSet({set,projectId,busy,act}) {
  const [rulesFile,setRulesFile]=useState(null),editable=set.status==='draft',base=`/projects/${projectId}/segment-sets/${set.id}`;
  const confirm=(id,justification)=>act(()=>experiment.post(`${base}/segments/${id}/confirmation`,{justification}));
  const importRules=event=>{event.preventDefault();act(async()=>{const result=await experiment.importRules(projectId,set.id,rulesFile);setRulesFile(null);return result;});};
  return <>
    <Card><div className="section-heading"><h2>Versão {set.version}</h2><span>{editable ? 'Rascunho' : 'Congelado'}</span></div>
      {!editable && <p className="muted">Hash do conteúdo: <code className="artifact-path">{set.content_sha256}</code></p>}
      {set.warnings.map(warning=><p className="notice compact" key={warning}>{warning}</p>)}
      <details className="secondary-section"><summary>Texto do documento fora dos segmentos ({set.uncovered.total} linhas)</summary>
        <ul>{set.uncovered.lines.map((line,index)=><li key={index}>Página {line.page}: {line.text}</li>)}</ul>
        {set.uncovered.total>set.uncovered.lines.length && <p className="muted">São mostradas as primeiras {set.uncovered.lines.length} linhas.</p>}</details>
    </Card>
    <Card><div className="section-heading"><h2>Regras selecionadas</h2><span>{set.rules.length}</span></div>
      {set.rules.length===0 ? <p className="muted">Nenhuma regra importada.</p> : <div className="table-scroll"><table><thead><tr><th>Regra</th><th>Enunciado</th><th>Segmentos</th></tr></thead>
        <tbody>{set.rules.map(rule=><tr key={rule.code}><td>{rule.code}</td><td>{rule.statement}</td><td>{rule.segments.join(', ')}</td></tr>)}</tbody></table></div>}
      {editable && <form className="research-form" onSubmit={importRules}>
        <label>Arquivo de regras (JSON)<input key={set.rules.length} type="file" accept=".json,application/json" required disabled={busy} onChange={event=>setRulesFile(event.target.files[0] ?? null)}/></label>
        <Button type="submit" variant="secondary" disabled={busy || !rulesFile}>{set.rules.length ? 'Substituir regras' : 'Importar regras'}</Button></form>}
    </Card>
    <Card><div className="section-heading"><h2>Segmentos</h2><span>{set.segments.length}</span></div>
      {set.segments.map(segment=><Segment key={segment.id} segment={segment} editable={editable} busy={busy} onConfirm={confirm}/>)}
    </Card>
    <ExperimentSegmentCheck set={set} projectId={projectId} busy={busy} act={act}/>
    {editable && <Card><div className="section-heading"><div><h2>Congelar</h2><p>Depois de congelado, o conjunto não pode ser alterado. Uma mudança exige nova versão.</p></div></div>
      {set.pending_confirmations>0 && <p className="notice compact">{set.pending_confirmations} segmento(s) aguardando confirmação do texto.</p>}
      <Button disabled={busy || set.pending_confirmations>0 || set.rules.length===0} onClick={()=>act(()=>experiment.post(`${base}/freeze`))}>Congelar versão {set.version}</Button>
    </Card>}
  </>;
}
