import {useState} from 'react';
import {useResearch} from '../hooks/useResearch';
import {experiment} from '../services/experiment.service';
import {ROUND_LABELS,decimal,number,percent} from '../utils/experiment';
import Button from './Button';
import Card from './Card';
import ErrorMessage from './ErrorMessage';

const QUESTION_LABELS={julgamento:'Julgamento',item_gabarito:'Item do gabarito',adequado:'Adequado ao requisito'};

function Judge({judge,pending,base,busy,act}) {
  const [file,setFile]=useState(null);
  return <section className="review-item"><div className="section-heading"><h3>Avaliador {judge}</h3><span>{pending ? 'Aguardando respostas' : 'Respostas importadas'}</span></div>
    <form className="research-form" onSubmit={event=>{event.preventDefault();act(()=>experiment.upload(`${base}/judges/${judge}/answers`,file));}}>
      <Button variant="secondary" disabled={busy} onClick={()=>act(()=>experiment.download(`${base}/judges/${judge}/workbook.xlsx`,`julgamento-${judge}.xlsx`))}>Baixar planilha de {judge}</Button>
      {pending && <><label>Planilha respondida por {judge}<input type="file" accept=".xlsx" required disabled={busy} onChange={event=>setFile(event.target.files[0] ?? null)}/></label>
        <Button type="submit" disabled={busy || !file}>Importar respostas de {judge}</Button></>}
    </form></section>;
}
function Decision({item,busy,onSave}) {
  const [answers,setAnswers]=useState(item.decision?.answers ?? {}),[justification,setJustification]=useState(item.decision?.justification ?? '');
  return <section className="review-item"><div className="section-heading"><h3>Item {item.code}</h3><span>{item.decision ? 'Decidido' : 'Sem decisão'}</span></div>
    <details><summary>Conteúdo do item</summary><dl>{item.content.map(entry=><div key={entry.label}><dt><strong>{entry.label}</strong></dt><dd className="preserve-text">{entry.value || '—'}</dd></div>)}</dl></details>
    <div className="table-scroll"><table><thead><tr><th>Avaliador</th>{item.questions.map(question=><th key={question.key}>{question.label}</th>)}<th>Justificativa</th></tr></thead>
      <tbody>{item.answers.map(answer=><tr key={answer.judge}><td>{answer.judge}</td>{item.questions.map(question=><td key={question.key}>{answer[question.key] ?? '—'}</td>)}<td>{answer.justificativa ?? '—'}</td></tr>)}</tbody></table></div>
    <form className="research-form" onSubmit={event=>{event.preventDefault();onSave({answers,justification});}}>
      <div className="experiment-fields">{item.questions.map(question=><label key={question.key}>{question.label} (decisão)<select disabled={busy} value={answers[question.key] ?? ''} onChange={event=>setAnswers({...answers,[question.key]:event.target.value || null})}>
        <option value="">Nenhum</option>{question.options.map(option=><option key={option} value={option}>{option}</option>)}</select></label>)}</div>
      <label>Justificativa da decisão<textarea required rows={2} maxLength={4000} disabled={busy} value={justification} onChange={event=>setJustification(event.target.value)}/></label>
      <Button type="submit" variant="secondary" disabled={busy || !justification.trim()}>Registrar decisão de {item.code}</Button>
    </form></section>;
}
function Discussion({base,busy,act}) {
  const {data,error,reload}=useResearch(`${base}/discussion`,false,experiment);
  if(error)return <ErrorMessage>{error}</ErrorMessage>;
  if(!data?.length)return null;
  return <Card><div className="section-heading"><div><h2>Discussão</h2><p>Itens em que alguém discordou ou não soube julgar. A origem continua escondida até o fim da rodada.</p></div><span>{data.filter(item=>!item.decision).length} sem decisão</span></div>
    {data.map(item=><Decision key={`${item.code}:${item.decision?.decided_at ?? ''}`} item={item} busy={busy} onSave={input=>act(async()=>{await experiment.put(`${base}/items/${item.code}/decision`,input);reload();})}/>)}</Card>;
}

export default function ExperimentRound({projectId,round,busy,act}) {
  const base=`/projects/${projectId}/judgement-rounds/${round.id}`,complete=round.missing_judges.length===0;
  return <>
    <Card><div className="section-heading"><div><h2>{round.name}</h2><p>{ROUND_LABELS[round.kind]}</p></div><span>{number(round.items)} itens{round.parameters.sampled && ` de ${number(round.parameters.population)}`}</span></div>
      {round.judges.map(judge=><Judge key={judge} judge={judge} pending={round.missing_judges.includes(judge)} base={base} busy={busy} act={act}/>)}</Card>
    {complete && <Card><div className="section-heading"><div><h2>Concordância</h2><p>Calculada sobre as respostas individuais, antes da discussão.</p></div></div>
      <div className="table-scroll"><table><thead><tr><th>Pergunta</th><th>Itens comparados</th><th>Iguais</th><th>Não comparados</th><th>Percentual</th><th>Alfa de Krippendorff</th></tr></thead>
        <tbody>{Object.entries(round.agreement).map(([field,value])=><tr key={field}><td>{QUESTION_LABELS[field]}</td><td>{number(value.compared)}</td><td>{number(value.agreed)}</td><td>{number(value.not_compared)}</td><td>{percent(value.percent)}</td><td>{decimal(value.alpha)}</td></tr>)}</tbody></table></div></Card>}
    {complete && <Discussion base={base} busy={busy} act={act}/>}
    {complete && <Card><div className="section-heading"><div><h2>Resultado</h2><p>O arquivo revela a configuração e a execução de cada item.</p></div></div>
      {round.finished ? <Button disabled={busy} onClick={()=>act(()=>experiment.download(`${base}/results.csv`,`julgamento-${round.kind}.csv`))}>Exportar resultado</Button> : <p className="muted">Faltam {round.to_discuss} decisões para encerrar a rodada.</p>}</Card>}
  </>;
}
