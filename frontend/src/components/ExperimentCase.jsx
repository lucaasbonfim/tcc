import {RESULT_LABELS} from '../utils/research';
import {ANSWER_LABELS,CASE_LABELS,RETURN_LABELS,RUN_LABELS,VERDICT_LABELS,duration} from '../utils/experiment';

const List=({items})=>items?.length ? <ol>{items.map((item,index)=><li key={index}>{item}</li>)}</ol> : 'Nenhum';
const Code=({children})=><div className="table-scroll"><pre className="code-editor">{children}</pre></div>;
const Log=({title,text})=>text ? <details><summary>{title}</summary><Code>{text}</Code></details> : null;

function CaseVersion({version}) {
  const {content,foundation}=version;
  return <details className="secondary-section" open={version.version===1}><summary>Caso, versão {version.version}{version.cycle>0 && ` (ciclo ${version.cycle})`}</summary>
    {foundation && <p className="notice compact">Fundamento da correção: [{foundation.segmento}] {foundation.trecho}</p>}
    <dl className="item-details">
      <div><dt>Objetivo</dt><dd>{content.objetivo}</dd></div><div><dt>Segmentos</dt><dd>{content.segmentos.join(', ')}</dd></div>
      <div><dt>Pré-condições</dt><dd><List items={content.pre_condicoes}/></dd></div><div><dt>Dados de entrada</dt><dd><List items={content.dados_entrada}/></dd></div>
      <div><dt>Passos</dt><dd><List items={content.passos}/></dd></div><div><dt>Resultado esperado</dt><dd>{content.resultado_esperado}</dd></div>
      <div><dt>Cenário e técnica</dt><dd>{content.tipo_cenario} · {content.tecnica}<br/>{content.tecnica_justificativa}</dd></div>
      <div><dt>Automatizável</dt><dd>{content.automatizavel ? 'Sim' : 'Não'}<br/>{content.automatizacao_justificativa}</dd></div>
    </dl></details>;
}
function Test({test,review,run,verdict,back}) {
  return <section className="review-item experiment-test"><div className="section-heading"><h3>Teste, versão {test.version}</h3><span>Ciclo {test.cycle} · rodada {test.round}</span></div>
    <details><summary>Código do teste</summary><Code>{test.code}</Code></details>
    {review && <div><p><strong>Revisão:</strong> {review.decision==='liberado' ? 'Liberado' : 'Devolvido'}</p>
      {review.problems.map((problem,index)=><div className="notice compact" key={index}><p>{problem.motivo}</p>{problem.trechos.map((item,position)=><small key={position}>{item.origem}: {item.texto}</small>)}</div>)}</div>}
    {run && <div><p><strong>Execução:</strong> {RUN_LABELS[run.status] ?? run.status} ({duration(Number(run.duration_ms))})</p>
      {run.result.tests?.length>0 && <div className="table-scroll"><table><thead><tr><th>Método</th><th>Resultado</th><th>Observado</th></tr></thead><tbody>{run.result.tests.map((item,index)=><tr key={index}><td>{item.test_name}</td><td>{RESULT_LABELS[item.status] ?? item.status}</td><td className="result-observation">{item.observed}</td></tr>)}</tbody></table></div>}
      <Log title="Registro da compilação" text={[run.result.compilation?.stdout,run.result.compilation?.stderr].filter(Boolean).join('\n')}/>
      <Log title="Registro da execução" text={[run.result.stdout,run.result.stderr,run.result.execution?.stderr].filter(Boolean).join('\n')}/></div>}
    {verdict && <div><p><strong>Parecer:</strong> {VERDICT_LABELS[verdict.classification]}</p><p className="preserve-text">{verdict.content.justificativa}</p>
      {verdict.content.trecho_requisito && <p className="notice compact">[{verdict.content.segmento}] {verdict.content.trecho_requisito}</p>}
      {verdict.content.trecho_log && <Log title="Trecho do registro citado" text={verdict.content.trecho_log}/>}
      {verdict.content.elementos_ausentes.length>0 && <p className="muted">Elementos ausentes: {verdict.content.elementos_ausentes.join('; ')}</p>}</div>}
    {back && <div className="notice compact"><p><strong>Devolução {RETURN_LABELS[back.reason]}:</strong> {back.accepted ? 'aceita' : `recusada (${back.refusal})`}</p>
      {back.answer && <p>Resposta: {ANSWER_LABELS[back.answer]}{back.guidance && `. ${back.guidance}`}</p>}</div>}
  </section>;
}

export default function ExperimentCase({data,item}) {
  const versions=data.versions.filter(version=>version.case_id===item.id),tests=data.tests.filter(test=>test.case_id===item.id);
  return <div><div className="section-heading"><div><span className="item-code">{item.code}</span><h2>{versions.at(-1)?.content.titulo}</h2></div><span>{CASE_LABELS[item.status]}</span></div>
    {item.status_reason && <p className="notice compact">{item.status_reason}</p>}
    {versions.map(version=><CaseVersion key={version.id} version={version}/>)}
    {tests.map(test=>{
      const run=data.runs.find(value=>value.unit_test_id===test.id),verdict=run && data.verdicts.find(value=>value.test_execution_id===run.id);
      return <Test key={test.id} test={test} run={run} verdict={verdict} review={data.reviews.find(value=>value.unit_test_id===test.id)} back={verdict && data.returns.find(value=>value.verdict_id===verdict.id)}/>;
    })}
  </div>;
}
