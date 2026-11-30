// Contratos de saída dos agentes. O esquema é verificado na chamada; as funções de validação
// conferem o que o esquema não expressa e devolvem a lista de problemas.
const object=properties=>({type:'object',properties,required:Object.keys(properties),additionalProperties:false});
const text=(maxLength=4000)=>({type:'string',minLength:1,maxLength});
const list=(items,minItems=0,maxItems=400)=>({type:'array',items,minItems,maxItems});
const choice=values=>({type:'string',enum:values});
const nullable=schema=>({anyOf:[schema,{type:'null'}]});

export const FINDING_TYPES=Object.freeze(['ambiguidade','omissao','inconsistencia']);
export const SCENARIOS=Object.freeze(['positivo','negativo','alternativo','valor_limite']);
export const CLASSIFICATIONS=Object.freeze(['conforme','divergencia','erro_do_teste','erro_de_ambiente','requisito_ambiguo','inconclusivo']);
export const RETURN_REASONS=Object.freeze(['D1','D2','D3','D4','D5']);
export const RETURN_ANSWERS=Object.freeze(['manter_caso','corrigir_caso','nao_resolvido']);
// Evidências exigidas por motivo de devolução.
export const RETURN_EVIDENCE=Object.freeze({D1:['mensagem_do_compilador','trecho_do_teste'],D2:['registro_da_excecao','trecho_da_preparacao'],
  D3:['resultado_esperado','trecho_do_requisito'],D4:['regra_do_caso','trecho_da_verificacao','resultado_da_execucao'],D5:['conteudo_do_caso','trecho_do_teste']});
const EVIDENCE_TYPES=[...new Set(Object.values(RETURN_EVIDENCE).flat())];

const missing=(ids,known,label)=>ids.filter(id=>!known.has(id)).map(id=>`${label} inexistente: ${id}`);
const duplicated=ids=>[...new Set(ids.filter((id,index)=>ids.indexOf(id)!==index))];
// Cada item pedido precisa de exatamente uma resposta.
function exactlyOnce(answered,expected,label) {
  return [...missing(answered,new Set(expected),label),...duplicated(answered).map(id=>`${label} repetido: ${id}`),
    ...expected.filter(id=>!answered.includes(id)).map(id=>`${label} sem resposta: ${id}`)];
}

// Dúvidas são registradas para exame humano posterior; ninguém as responde durante a execução.
const DOUBTS=list(object({segmentos:list(text(40),0,30),duvida:text()}),0,100);
const referenced=(items,label,known)=>items.flatMap((item,index)=>[...missing(item.segmentos,known,'segmento'),...duplicated(item.segmentos).map(id=>`segmento repetido: ${id}`)]
  .map(problem=>`${label}[${index}]: ${problem}`));

export const ANALYSIS_SCHEMA=object({apontamentos:list(object({tipo:choice(FINDING_TYPES),segmentos:list(text(40),1,30),descricao:text(),justificativa:text()})),duvidas:DOUBTS});
export const validateAnalysis=segmentIds=>output=>{
  const known=new Set(segmentIds);
  return [...referenced(output.apontamentos,'apontamentos',known),...referenced(output.duvidas,'duvidas',known)];
};

const CASE=object({titulo:text(300),objetivo:text(1000),segmentos:list(text(40),1,30),pre_condicoes:list(text(1000),0,30),dados_entrada:list(text(1000),0,30),
  passos:list(text(1000),1,40),resultado_esperado:text(2000),tipo_cenario:choice(SCENARIOS),tecnica:text(200),tecnica_justificativa:text(1000),
  automatizavel:{type:'boolean'},automatizacao_justificativa:text(1000)});
export const CASES_SCHEMA=object({casos:list(object({id_regra:text(40),...CASE.properties}),1),duvidas:DOUBTS});
export const validateCases=({segmentIds,ruleIds})=>output=>[
  ...referenced(output.casos,'casos',new Set(segmentIds)),...referenced(output.duvidas,'duvidas',new Set(segmentIds)),
  ...output.casos.flatMap((item,index)=>missing([item.id_regra],new Set(ruleIds),'regra').map(problem=>`casos[${index}]: ${problem}`)),
  ...ruleIds.filter(id=>!output.casos.some(item=>item.id_regra===id)).map(id=>`regra sem caso de teste: ${id}`)];

// O nome da classe vem do código do caso, para que o vínculo não dependa do agente.
export const testClassName=caseCode=>`${caseCode.replace(/[^A-Za-z0-9]+/g,'_')}_Test`;
export const TESTS_SCHEMA=object({testes:list(object({codigo_caso:text(60),pacote:nullable(text(200)),codigo:nullable(text(50000)),impedimento:nullable(text(2000))}),1)});
const FORBIDDEN=[[/@(SpringBootTest|WebMvcTest|DataJpaTest|ContextConfiguration|SpringJUnitConfig)\b/,'não carregue o contexto do Spring'],
  [/\b(ProcessBuilder|Runtime\s*\.\s*getRuntime)\b/,'não execute comandos do sistema']];
export function validateTests(caseCodes) {
  return output=>[...exactlyOnce(output.testes.map(item=>item.codigo_caso),caseCodes,'caso'),...output.testes.flatMap(item=>{
    const problems=[],name=testClassName(item.codigo_caso);
    if((item.codigo===null)===(item.impedimento===null))problems.push('informe o código do teste ou o impedimento, e não os dois');
    if(item.codigo!==null) {
      if(!new RegExp(`\\bclass\\s+${name}\\b`).test(item.codigo))problems.push(`a classe deve se chamar ${name}`);
      const declared=item.codigo.match(/^\s*package\s+([\w.]+)\s*;/m)?.[1] ?? null;
      if(declared!==item.pacote)problems.push('o pacote informado difere do declarado no código');
      if(item.pacote!==null && !/^[A-Za-z_][A-Za-z0-9_]*(\.[A-Za-z_][A-Za-z0-9_]*)*$/.test(item.pacote))problems.push('pacote inválido');
      if(!/@(Test|ParameterizedTest)\b/.test(item.codigo))problems.push('o código não tem método de teste');
      for(const [pattern,message] of FORBIDDEN)if(pattern.test(item.codigo))problems.push(message);
    }
    return problems.map(problem=>`${item.codigo_caso}: ${problem}`);
  })];
}

export const REVIEW_SCHEMA=object({revisoes:list(object({codigo_caso:text(60),decisao:choice(['liberado','devolvido']),
  problemas:list(object({artefato:choice(['teste_unitario']),motivo:text(),trechos:list(object({origem:choice(['caso','requisito','teste']),texto:text()}),1,20)}),0,20)}),1)});
export const validateReview=caseCodes=>output=>[...exactlyOnce(output.revisoes.map(item=>item.codigo_caso),caseCodes,'caso'),
  ...output.revisoes.flatMap(item=>(item.decisao==='devolvido')===(item.problemas.length>0) ? [] : [`${item.codigo_caso}: um teste devolvido precisa de problemas, e um teste liberado não pode ter`])];

export const EVALUATION_SCHEMA=object({avaliacoes:list(object({codigo_caso:text(60),classificacao:choice(CLASSIFICATIONS),segmento:nullable(text(40)),trecho_requisito:nullable(text()),
  registro:nullable(choice(['compilacao','execucao'])),trecho_log:nullable(text()),justificativa:text(),elementos_ausentes:list(text(300),0,10),
  devolucao:nullable(object({motivo:choice(RETURN_REASONS),evidencias:list(object({tipo:choice(EVIDENCE_TYPES),texto:text()}),1,10)}))}),1)});
export const validateEvaluation=({caseCodes,segmentIds})=>output=>[...exactlyOnce(output.avaliacoes.map(item=>item.codigo_caso),caseCodes,'caso'),
  ...output.avaliacoes.flatMap(item=>{
    const problems=[];
    if(item.segmento!==null)problems.push(...missing([item.segmento],new Set(segmentIds),'segmento'));
    const absent=['segmento','trecho_requisito','registro','trecho_log'].filter(key=>item[key]===null);
    if(absent.length>0 && item.elementos_ausentes.length===0)problems.push(`indique em elementos_ausentes o que falta: ${absent.join(', ')}`);
    if((item.classificacao==='erro_do_teste')!==(item.devolucao!==null))problems.push('a devolução existe somente para erro_do_teste');
    if(item.devolucao) {
      const given=item.devolucao.evidencias.map(evidence=>evidence.tipo);
      problems.push(...RETURN_EVIDENCE[item.devolucao.motivo].filter(type=>!given.includes(type)).map(type=>`${item.devolucao.motivo} exige a evidência ${type}`));
    }
    return problems.map(problem=>`${item.codigo_caso}: ${problem}`);
  })];

export const RETURN_SCHEMA=object({respostas:list(object({codigo_caso:text(60),acao:choice(RETURN_ANSWERS),orientacao:nullable(text()),caso:nullable(CASE),
  fundamento:nullable(object({segmento:text(40),trecho:text()}))}),1)});
export const validateReturn=({caseCodes,segmentIds})=>output=>[...exactlyOnce(output.respostas.map(item=>item.codigo_caso),caseCodes,'caso'),
  ...output.respostas.flatMap(item=>{
    const problems=[],corrects=item.acao==='corrigir_caso',known=new Set(segmentIds);
    if(corrects!==(item.caso!==null) || corrects!==(item.fundamento!==null))problems.push('caso e fundamento são obrigatórios somente para corrigir_caso');
    if(item.acao==='manter_caso' && item.orientacao===null)problems.push('informe a orientação para a correção do teste');
    if(item.caso)problems.push(...missing(item.caso.segmentos,known,'segmento'));
    if(item.fundamento)problems.push(...missing([item.fundamento.segmento],known,'segmento'));
    return problems.map(problem=>`${item.codigo_caso}: ${problem}`);
  })];
