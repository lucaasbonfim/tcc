import {useState} from 'react';
import {date,shortId} from '../utils/research';
import {CONFIGURATION_LABELS,EFFORT_LABELS,REFERENCE_LABELS,SYSTEM_LABELS} from '../utils/experiment';
import Button from './Button';

// Sem valores iniciais: os limites são definidos pelo piloto, e um padrão da tela poderia passar por escolha.
const NUMBERS=[['repetitions','Repetições',1,30],['review_rounds','Rodadas de revisão',0,10],['correction_cycles','Ciclos de correção',0,10],['retrieved_segments','Segmentos recuperados',1,50],['retrieved_code_units','Unidades de código recuperadas',1,50]];

export default function ExperimentExecutionForm({project,sets,references,started,busy,onCreate}) {
  const [form,setForm]=useState({code_version_id:'',segment_set_id:'',system_version:'',effort:'',...Object.fromEntries(NUMBERS.map(([key])=>[key,'']))});
  const [configurations,setConfigurations]=useState(Object.keys(CONFIGURATION_LABELS));
  const frozen=sets.filter(set=>set.status==='frozen'),set=(key,value)=>setForm(current=>({...current,[key]:value}));
  const open=Object.keys(REFERENCE_LABELS).filter(kind=>!references.some(item=>item.kind===kind));
  const select=(key,label,options)=><label>{label}<select required disabled={busy} value={form[key]} onChange={event=>set(key,event.target.value)}><option value="">Selecione</option>
    {options.map(([value,text])=><option key={value} value={value}>{text}</option>)}</select></label>;
  const submit=event=>{event.preventDefault();onCreate({...form,configurations,...Object.fromEntries(NUMBERS.map(([key])=>[key,Number(form[key])]))});};
  if(!frozen.length)return <p className="muted">Congele um conjunto de segmentos antes de configurar execuções.</p>;
  return <form className="research-form" onSubmit={submit}>
    {!started && open.length>0 && <p className="notice compact">Gabarito ainda não fechado: {open.map(kind=>REFERENCE_LABELS[kind]).join(' e ')}. Depois que a primeira execução começar, ele não poderá mais ser fechado.</p>}
    <div className="experiment-fields">
      {select('segment_set_id','Conjunto de segmentos',frozen.map(item=>[item.id,`Versão ${item.version} · ${item.document_name}`]))}
      {select('code_version_id','Versão do código',project.versions.map(item=>[item.id,`${item.requested_ref} · ${shortId(item.commit_sha)} · ${date(item.resolved_at)}`]))}
      {select('system_version','Versão do sistema',Object.entries(SYSTEM_LABELS))}
      {select('effort','Nível de esforço',Object.entries(EFFORT_LABELS))}
      {NUMBERS.map(([key,label,min,max])=><label key={key}>{label}<input type="number" required min={min} max={max} disabled={busy} value={form[key]} onChange={event=>set(key,event.target.value)}/></label>)}
    </div>
    <fieldset disabled={busy}><legend>Configurações</legend>{Object.entries(CONFIGURATION_LABELS).map(([key,label])=><label className="checkbox-label" key={key}>
      <input type="checkbox" checked={configurations.includes(key)} onChange={event=>setConfigurations(current=>event.target.checked ? [...current,key] : current.filter(item=>item!==key))}/><span>{label}</span></label>)}</fieldset>
    <Button type="submit" loading={busy} disabled={!configurations.length}>Criar execuções</Button>
    <small>As execuções entram na fila e são processadas uma de cada vez. Modelo, instruções, esquemas e versão do Claude Code são registrados automaticamente.</small>
  </form>;
}
