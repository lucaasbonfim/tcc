import {assert} from '../../research/shared/errors.js';

export const RULES_FORMAT='1';
const MAX_RULES=200,MAX_ERRORS=30,RULE_ID=/^[A-Z0-9]{2,20}-R[0-9]{2,4}$/;
const isObject=value=>value!==null && typeof value==='object' && !Array.isArray(value);

// Cada regra tem identificador próprio, porque os documentos não numeram as regras de negócio.
export function parseRulesFile(file,segmentIds) {
  const errors=[],fail=(path,message)=>{if(errors.length<MAX_ERRORS)errors.push(`${path}: ${message}`);};
  assert(isObject(file),'Arquivo de regras inválido: objeto JSON obrigatório.',422);
  const known=(value,keys,path)=>{for(const key of Object.keys(value))if(!keys.includes(key))fail(`${path}.${key}`,'campo desconhecido');};
  known(file,['versao_formato','regras'],'arquivo');
  if(file.versao_formato!==RULES_FORMAT)fail('arquivo.versao_formato',`use "${RULES_FORMAT}"`);
  const list=Array.isArray(file.regras) ? file.regras : [];
  if(list.length===0 || list.length>MAX_RULES)fail('arquivo.regras',`informe de 1 a ${MAX_RULES} regras`);
  const available=new Set(segmentIds),seen=new Set(),rules=[];
  list.slice(0,MAX_RULES).forEach((item,index)=>{
    const path=`regras[${index}]`;
    if(!isObject(item))return fail(path,'objeto obrigatório');
    known(item,['id_regra','enunciado','segmentos'],path);
    if(!RULE_ID.test(item.id_regra ?? ''))fail(`${path}.id_regra`,'use o formato PROJETO-R01');
    else if(seen.has(item.id_regra))fail(`${path}.id_regra`,'repetido');
    else seen.add(item.id_regra);
    if(typeof item.enunciado!=='string' || !item.enunciado.trim() || item.enunciado.length>2000)fail(`${path}.enunciado`,'texto de até 2000 caracteres');
    const segments=Array.isArray(item.segmentos) ? item.segmentos : [];
    if(segments.length===0 || new Set(segments).size!==segments.length)fail(`${path}.segmentos`,'liste ao menos um segmento, sem repetição');
    for(const id of segments)if(!available.has(id))fail(`${path}.segmentos`,`segmento inexistente: ${id}`);
    rules.push({code:item.id_regra,statement:item.enunciado,segments});
  });
  assert(errors.length===0,`Arquivo de regras recusado.\n${errors.join('\n')}`,422);
  return rules;
}
