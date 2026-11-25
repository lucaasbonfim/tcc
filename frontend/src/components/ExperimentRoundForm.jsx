import {useState} from 'react';
import {date} from '../utils/research';
import {CONFIGURATION_LABELS,ROUND_LABELS,SYSTEM_LABELS} from '../utils/experiment';
import Button from './Button';

const VERSIONS=[['initial','Inicial'],['final','Final'],['both','Ambas']];

export default function ExperimentRoundForm({executions,busy,onCreate}) {
  const completed=executions.filter(item=>item.status==='completed');
  const [form,setForm]=useState({kind:'',name:'',judges:'A1, A2',sample:'',case_version:''}),[selected,setSelected]=useState(null);
  const ids=selected ?? completed.map(item=>item.id),set=(key,value)=>setForm(current=>({...current,[key]:value}));
  if(!completed.length)return <p className="muted">Disponível depois da primeira execução concluída.</p>;
  const submit=event=>{event.preventDefault();onCreate({kind:form.kind,name:form.name,judges:form.judges.toUpperCase().split(/[\s,;]+/).filter(Boolean),execution_ids:ids,
    ...(form.sample ? {sample:Number(form.sample)} : {}),...(form.kind==='cases' ? {case_version:form.case_version} : {})});};
  return <form className="research-form" onSubmit={submit}>
    <div className="experiment-fields">
      <label>O que será julgado<select required disabled={busy} value={form.kind} onChange={event=>set('kind',event.target.value)}><option value="">Selecione</option>{Object.entries(ROUND_LABELS).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label>
      <label>Nome da rodada<input required maxLength={120} disabled={busy} value={form.name} onChange={event=>set('name',event.target.value)}/></label>
      <label>Siglas dos avaliadores<input required disabled={busy} value={form.judges} onChange={event=>set('judges',event.target.value)}/></label>
      <label>Amostra (vazio para todos)<input type="number" min={1} disabled={busy} value={form.sample} onChange={event=>set('sample',event.target.value)}/></label>
      {form.kind==='cases' && <label>Versão dos casos<select required disabled={busy} value={form.case_version} onChange={event=>set('case_version',event.target.value)}><option value="">Selecione</option>{VERSIONS.map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label>}
    </div>
    <fieldset disabled={busy}><legend>Execuções incluídas</legend>{completed.map(item=><label className="checkbox-label" key={item.id}><input type="checkbox" checked={ids.includes(item.id)}
      onChange={event=>setSelected(event.target.checked ? [...ids,item.id] : ids.filter(id=>id!==item.id))}/><span>{CONFIGURATION_LABELS[item.configuration]} · {SYSTEM_LABELS[item.system_version]} · repetição {item.repetition} · {date(item.created_at)}</span></label>)}</fieldset>
    <Button type="submit" loading={busy} disabled={!ids.length}>Criar rodada</Button>
    <small>Os itens são embaralhados e recebem códigos próprios. As siglas não devem identificar as pessoas.</small>
  </form>;
}
