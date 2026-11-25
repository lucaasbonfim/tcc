import {useState} from 'react';
import {Link,useParams} from 'react-router-dom';
import {useResearch} from '../hooks/useResearch';
import {research} from '../services/research.service';
import {date} from '../utils/research';
import Card from '../components/Card';
import Button from '../components/Button';
import Loading from '../components/Loading';
import ErrorMessage from '../components/ErrorMessage';

const STEPS=[['inputs','Segmentos e regras','Importe, confira e congele o que os agentes vão receber.'],['judgement','Avaliação humana','Feche o gabarito antes das execuções; depois, distribua as planilhas e registre as decisões.'],
  ['executions','Execuções','Configure as repetições, acompanhe a fila e exporte os dados.']];

export default function ResearchProjectPage() {
  const {projectId}=useParams(),{data:project,error,loading,reload}=useResearch(`/projects/${projectId}`);
  const [actionError,setActionError]=useState(''),[busy,setBusy]=useState(false),[document,setDocument]=useState(null),[file,setFile]=useState(null);
  async function action(work){setBusy(true);setActionError('');try{await work();}catch(cause){setActionError(cause.message);}finally{setBusy(false);}}
  if(loading && !project)return <Loading>Carregando projeto…</Loading>;
  if(!project)return <ErrorMessage>{error}</ErrorMessage>;
  return <div className="page-stack">
    <div className="page-heading"><div><Link className="back-link" to="/admin/projects">← Projetos</Link><h1>{project.name}</h1>{project.description && <p>{project.description}</p>}
      <a className="repository-label" href={project.repository_url} target="_blank" rel="noreferrer">{project.repository_url.replace('https://github.com/','')} ↗</a></div>
      <div className="heading-actions"><Link className="secondary-link" to={`/admin/projects/${projectId}/edit`}>Editar projeto</Link></div></div>
    <ErrorMessage>{error || actionError}</ErrorMessage>
    <Card><div className="section-heading"><h2>Etapas do experimento</h2></div><div className="action-list">{STEPS.map(([path,label,description])=><div className="action-row" key={path}><div><Link to={`/admin/projects/${projectId}/${path}`}>{label}</Link><p>{description}</p></div></div>)}</div></Card>
    <Card><div className="section-heading"><div><h2>Documento de requisitos</h2><p>Cada arquivo enviado é preservado como uma versão.</p></div><span>{project.documents.length}</span></div>
      <div className="document-selection">{!project.documents.length ? <p className="muted">Nenhum documento adicionado.</p> : project.documents.map(item=><div className="document-row" key={item.id}><label><span>{item.name} · v{item.version} · {item.page_count} páginas</span></label>
        <button className="text-button" disabled={busy} onClick={()=>action(async()=>setDocument(await research.get(`/projects/${projectId}/documents/${item.id}`)))}>Consultar extração</button></div>)}</div>
      <form className="document-upload research-form" onSubmit={event=>{event.preventDefault();if(file)action(async()=>{await research.upload(projectId,file);setFile(null);reload();});}}>
        <label>Selecionar documento<input key={project.documents.length} type="file" accept=".pdf,.txt,.md" required disabled={busy} onChange={event=>setFile(event.target.files[0])}/><small>PDF com texto, TXT ou MD. Até 10 MiB; PDF até 200 páginas. Não há OCR.</small></label>
        <Button variant="secondary" type="submit" disabled={busy || !file}>Adicionar documento</Button></form>
      {document && <div className="extraction-panel"><div className="section-heading"><h3>{document.name} · v{document.version}</h3><button className="text-button" onClick={()=>setDocument(null)}>Fechar extração</button></div>
        {document.warnings.map((warning,index)=><p className="notice compact" key={index}>{warning}</p>)}
        <Button variant="secondary" disabled={busy} onClick={()=>action(()=>research.download(`/projects/${projectId}/documents/${document.id}/download`,document.name))}>Baixar original</Button>
        <div className="document-pages">{document.pages.map(page=><details key={page.page}><summary>Página {page.page}</summary><p className="preserve-text">{page.text || 'Sem texto extraído.'}</p></details>)}</div></div>}
    </Card>
    <Card><div className="section-heading"><div><h2>Versões do código</h2><p>Para registrar outra versão, informe a branch, a tag ou o commit em Editar projeto.</p></div><span>{project.versions.length}</span></div>
      <div className="table-scroll"><table><thead><tr><th>Referência</th><th>Commit</th><th>Registrada em</th></tr></thead><tbody>{project.versions.map(item=><tr key={item.id}><td>{item.requested_ref}</td><td><code className="artifact-path">{item.commit_sha}</code></td><td>{date(item.resolved_at)}</td></tr>)}</tbody></table></div></Card>
  </div>;
}
