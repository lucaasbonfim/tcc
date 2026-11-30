import {Link} from 'react-router-dom';
import {useResearch} from '../hooks/useResearch';
import {number} from '../utils/experiment';
import ErrorMessage from '../components/ErrorMessage';
import Loading from '../components/Loading';
import Card from '../components/Card';

export default function ResearchDashboardPage() {
  const {data,error,loading}=useResearch('/projects'),projects=data ?? [],open=projects.filter(item=>item.open_executions>0);
  return <div className="page-stack">
    <div className="page-heading"><div><h1>Início</h1><p>{open.length ? 'Há execuções em andamento ou na fila.' : 'Nenhuma execução em andamento.'}</p></div><Link className="action-link" to="/admin/projects">Ver projetos</Link></div>
    <ErrorMessage>{error}</ErrorMessage>
    {loading && !data ? <Loading>Carregando projetos…</Loading> : !projects.length ? <Card><div className="getting-started"><h3>Nenhum projeto cadastrado.</h3><p>Cadastre o repositório do GitHub e anexe o documento de requisitos.</p><Link to="/admin/projects/new">Cadastrar primeiro projeto</Link></div></Card>
      : <Card><div className="section-heading"><h2>Projetos</h2><span>{projects.length}</span></div><div className="table-scroll"><table>
        <thead><tr><th>Projeto</th><th>Em andamento</th><th>Concluídas</th><th><span className="sr-only">Ação</span></th></tr></thead>
        <tbody>{projects.map(item=><tr key={item.id}><td><Link to={`/admin/projects/${item.id}`}>{item.name}</Link></td><td>{number(item.open_executions)}</td><td>{number(item.completed_executions)}</td>
          <td><Link to={`/admin/projects/${item.id}/executions`}>Ver execuções</Link></td></tr>)}</tbody></table></div></Card>}
  </div>;
}
