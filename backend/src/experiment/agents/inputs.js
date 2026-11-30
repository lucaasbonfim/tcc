import {assert} from '../../research/shared/errors.js';
import {maskJava} from '../retrieval/java-units.js';
import {testClassName} from './contracts.js';

// Limites da ferramenta de leitura: linhas longas e arquivos extensos seriam cortados.
const MAX_LINE=1500,MAX_LINES=1200;
const NOT_INFORMED='não informado';

// Só insere quebras em espaços de linhas muito longas; nenhuma palavra muda.
export function wrapLines(text,limit=MAX_LINE) {
  return text.split('\n').flatMap(line=>{
    const parts=[];let rest=line;
    while(rest.length>limit) {
      const at=rest.lastIndexOf(' ',limit),cut=at>0 ? at : limit;
      parts.push(rest.slice(0,cut));rest=rest.slice(at>0 ? cut+1 : cut);
    }
    return [...parts,rest];
  }).join('\n');
}
const json=value=>`${JSON.stringify(value,(_key,item)=>typeof item==='string' && item.length>MAX_LINE ? wrapLines(item).split('\n') : item,2)}\n`;

const segmentText=segment=>wrapLines([`## ${segment.internal_id}`,`Identificador original: ${segment.original_id ?? NOT_INFORMED}`,`Tipo: ${segment.kind ?? NOT_INFORMED}`,
  `Páginas: ${segment.pages.join(', ')}${segment.transcribed ? ' (texto transcrito de imagem)' : ''}`,'',segment.literal_text,''].join('\n'));

// Um segmento nunca é dividido entre arquivos, a menos que sozinho passe do limite.
export function segmentFiles(segments,prefix='segmentos') {
  assert(segments.length>0,'Nenhum segmento para preparar.',422);
  const groups=[[]];let lines=0;
  for(const segment of segments) {
    const content=segmentText(segment),count=content.split('\n').length;
    if(lines>0 && lines+count>MAX_LINES){groups.push([]);lines=0;}
    groups.at(-1).push(content);lines+=count;
  }
  return groups.map((group,index)=>({path:groups.length===1 ? `${prefix}.md` : `${prefix}-${String(index+1).padStart(2,'0')}.md`,content:group.join('\n')}));
}

// O enunciado escrito pelo pesquisador não segue para os agentes: eles recebem a regra pelos segmentos.
export const ruleFile=rules=>({path:'regras.json',content:json(rules.map(rule=>({id_regra:rule.code,segmentos:rule.segments})))});

const CASE_FIELDS=['titulo','objetivo','segmentos','pre_condicoes','dados_entrada','passos','resultado_esperado','tipo_cenario'];
const OWN_REASONING=['tecnica','tecnica_justificativa','automatizavel','automatizacao_justificativa'];
const pick=(value,keys)=>Object.fromEntries(keys.map(key=>[key,value[key]]));
export const caseFile=(cases,{forEvaluator=false}={})=>({path:'casos.json',content:json(cases.map(item=>({codigo_caso:item.code,id_regra:item.rule_code,
  classe_de_teste:testClassName(item.code),...pick(item.content,[...CASE_FIELDS,...(forEvaluator ? [] : OWN_REASONING)])})))});

export function codeFiles(units) {
  const files=units.map((unit,index)=>({path:`codigo/${String(index+1).padStart(2,'0')}-${unit.symbol.replace(/[^A-Za-z0-9]+/g,'_').slice(0,60)}.java`,content:`${wrapLines(unit.content)}\n`}));
  return [{path:'codigo.json',content:json(units.map((unit,index)=>({arquivo:files[index].path,origem:unit.path,simbolo:unit.symbol,unidade:unit.kind})))},...files];
}
// Comentários do teste podem trazer justificativas de quem o produziu; o avaliador não os recebe.
export const testFiles=(tests,{forEvaluator=false}={})=>tests.map(test=>({path:`testes/${testClassName(test.case_code)}.java`,
  content:`${wrapLines(forEvaluator ? maskJava(test.code,{literals:false}).replace(/[ \t]+$/gm,'') : test.code)}\n`}));

// Registros longos não são cortados: seguem em arquivos à parte, de até MAX_LINES linhas, indicados no registro do teste.
const INLINE_LINES=200;
function logField(base,name,text) {
  const lines=wrapLines(text).split('\n');
  if(lines.length<=INLINE_LINES)return {value:lines,files:[]};
  const files=[];
  for(let start=0;start<lines.length;start+=MAX_LINES)files.push({path:`${base}-${name}-${String(files.length+1).padStart(2,'0')}.log`,content:`${lines.slice(start,start+MAX_LINES).join('\n')}\n`});
  return {value:{linhas:lines.length,arquivos:files.map(file=>file.path)},files};
}
// Registros do executor, sem a identificação da configuração que produziu o teste.
export const executionFiles=executions=>executions.flatMap(({case_code,result})=>{
  const base=`registros/${testClassName(case_code)}`,parts=[];
  const log=(name,text)=>{const field=logField(base,name,text);parts.push(...field.files);return field.value;};
  const record={codigo_caso:case_code,situacao:result.status,
    compilacao:result.compilation && {codigo_de_saida:result.compilation.exit_code,mensagens:log('compilacao',`${result.compilation.stdout}${result.compilation.stderr}`)},
    execucao:result.execution && {codigo_de_saida:result.execution.exit_code,tempo_esgotado:result.execution.timed_out,testes:result.tests.map(test=>({nome:test.test_name,resultado:test.status,observado:test.observed.split('\n')})),
      saida:log('saida',result.stdout ?? ''),erros:log('erros',`${result.stderr ?? ''}${result.execution.stderr ?? ''}`)}};
  return [{path:`${base}.json`,content:json(record)},...parts];
});

export const requestFile=requests=>({path:'pedidos.json',content:json(requests)});

export const taskPrompt=(task,files,notes=[])=>[`Tarefa: ${task}`,'','Arquivos:',...files.map(file=>`- ${file.path}`),...(notes.length ? ['',...notes] : [])].join('\n');

// Arquivos da chamada que o agente não leu. A leitura é registrada pela ferramenta.
export function unreadFiles(files,uses) {
  const read=new Set(uses.filter(use=>use.tool==='Read' && !use.failed).map(use=>String(use.input?.file_path ?? '').replaceAll('\\','/')));
  return files.map(file=>file.path).filter(path=>![...read].some(target=>target===path || target.endsWith(`/${path}`)));
}
