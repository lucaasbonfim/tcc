import {useState} from 'react';
import {Link,useParams} from 'react-router-dom';
import {useResearch} from '../hooks/useResearch';
import {experiment} from '../services/experiment.service';
import {date,shortId} from '../utils/research';
import Button from '../components/Button';
import Card from '../components/Card';
import ErrorMessage from '../components/ErrorMessage';
import Loading from '../components/Loading';
import ExperimentSegmentSet from '../components/ExperimentSegmentSet';

export default function ExperimentInputsPage() {
  const {projectId}=useParams();
  const project=useResearch(`/projects/${projectId}`),sets=useResearch(`/projects/${projectId}/segment-sets`,false,experiment);
  const [documentId,setDocumentId]=useState(''),[file,setFile]=useState(null),[selected,setSelected]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
  async function act(work) {
    setBusy(true);setError('');
    try{const result=await work();setSelected(result);sets.reload();}catch(cause){setError(cause.message);}finally{setBusy(false);}
  }
  const importFile=event=>{event.preventDefault();act(async()=>{const result=await experiment.importSegments(projectId,documentId,file);setFile(null);return result;});};
  if(project.loading && !project.data)return <Loading>Carregando projeto…</Loading>;
  if(!project.data)return <ErrorMessage>{project.error}</ErrorMessage>;
  return <div className="page-stack">
    <div className="page-heading"><div><Link className="back-link" to={`/admin/projects/${projectId}`}>← {project.data.name}</Link><h1>Segmentos e regras</h1>
      <p>Importe os segmentos do documento, confira o texto e congele o conjunto que será usado nas execuções.</p></div></div>
    <ErrorMessage>{error ? <span className="preserve-text">{error}</span> : sets.error}</ErrorMessage>
    <Card><div className="section-heading"><h2>Importar segmentos</h2></div>
      {project.data.documents.length===0 ? <p className="muted">Adicione primeiro o documento de requisitos na página do projeto.</p> :
        <form className="research-form" onSubmit={importFile}>
          <label>Documento de origem<select required disabled={busy} value={documentId} onChange={event=>setDocumentId(event.target.value)}>
            <option value="">Selecione</option>{project.data.documents.map(item=><option key={item.id} value={item.id}>{item.name} (v{item.version}) · {shortId(item.sha256)}</option>)}</select></label>
          {documentId && <p className="muted">Hash do documento: <code className="artifact-path">{project.data.documents.find(item=>item.id===documentId)?.sha256}</code></p>}
          <label>Arquivo de segmentos (JSON)<input key={sets.data?.length ?? 0} type="file" accept=".json,application/json" required disabled={busy} onChange={event=>setFile(event.target.files[0] ?? null)}/></label>
          <Button type="submit" loading={busy} disabled={!documentId || !file}>Importar como nova versão</Button>
        </form>}
    </Card>
    <Card><div className="section-heading"><h2>Versões</h2><span>{sets.data?.length ?? 0}</span></div>
      {!sets.data?.length ? <p className="muted">Nenhum conjunto importado.</p> : <div className="table-scroll"><table>
        <thead><tr><th>Versão</th><th>Documento</th><th>Segmentos</th><th>A confirmar</th><th>Estado</th><th>Importado em</th><th><span className="sr-only">Ação</span></th></tr></thead>
        <tbody>{sets.data.map(item=><tr key={item.id}><td>{item.version}</td><td>{item.document_name} (v{item.document_version})</td><td>{item.segment_count}</td><td>{item.pending_confirmations}</td>
          <td>{item.status==='frozen' ? 'Congelado' : 'Rascunho'}</td><td>{date(item.created_at)}</td>
          <td><Button variant="secondary" disabled={busy} onClick={()=>act(()=>experiment.get(`/projects/${projectId}/segment-sets/${item.id}`))}>Abrir versão {item.version}</Button></td></tr>)}</tbody></table></div>}
    </Card>
    {selected && <ExperimentSegmentSet key={selected.id} set={selected} projectId={projectId} busy={busy} act={act}/>}
  </div>;
}
