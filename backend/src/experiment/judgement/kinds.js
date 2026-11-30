import {testClassName} from '../agents/contracts.js';

export const UNKNOWN='Não sei julgar';
export const CAUSES=Object.freeze(['Funcionalidade não implementada','Implementação diferente do requisito','Defeito no código']);
const info=(key,header,width=40)=>({key,header,kind:'info',width});
const answer=(key,header,extra={})=>({key,header,kind:'answer',...extra});
const item=info('item','Item',10),blank=key=>`{${key}}=""`;
const guidance=unknown=>`Cada linha é um item a julgar. Responda somente nas colunas verdes; células amarelas indicam resposta obrigatória ainda em branco. Julgue pelo requisito e pelas evidências da linha, sem consultar os outros avaliadores. Os itens estão em ordem aleatória e a origem não é informada. Use "${unknown}" se as informações não bastarem.`;
const requirementOf=(segments,ids)=>segments.filter(segment=>ids.includes(segment.internal_id)).map(segment=>`[${segment.internal_id}] ${segment.literal_text}`).join('\n\n');
const lines=list=>(list ?? []).map((value,index)=>`${index+1}. ${value}`).join('\n');

// O que cada tipo de rodada mostra e pergunta. Não há gabarito: os especialistas julgam o que os agentes produziram.
// `primary` é a resposta principal; `neutral` são as que valem como item não julgado. `decision` são os campos que
// formam a decisão por maioria, e `agreement`, os que entram na concordância. `rules` confere as respostas de uma linha.
export const JUDGEMENT_KINDS=Object.freeze({
  findings:{title:'Julgamento dos problemas apontados nos requisitos (QP1)',instructions:guidance(UNKNOWN),primary:'julgamento',neutral:[UNKNOWN],decision:['julgamento'],agreement:['julgamento'],
    columns:()=>[item,info('requisito','Segmentos citados',60),info('tipo','Tipo apontado',18),info('descricao','Problema apontado',50),info('justificativa_agente','Justificativa apresentada',40),
      answer('julgamento','O problema se confirma?',{width:20,options:['Confirmado','Não confirmado',UNKNOWN],missing:`AND({item}<>"",${blank('julgamento')})`}),
      answer('justificativa','Justificativa',{width:45,missing:`AND({julgamento}="Não confirmado",${blank('justificativa')})`})],
    row:(source,segments)=>({requisito:requirementOf(segments,source.segments),tipo:source.kind,descricao:source.description,justificativa_agente:source.justification}),
    rules:a=>[...(a.julgamento===null ? ['falta o julgamento'] : []),...(a.julgamento==='Não confirmado' && a.justificativa===null ? ['falta a justificativa'] : [])]},
  cases:{title:'Julgamento da adequação dos casos de teste (QP2)',instructions:guidance(UNKNOWN),primary:'adequado',neutral:[UNKNOWN],decision:['adequado'],agreement:['adequado'],
    columns:()=>[item,info('requisito','Segmentos que fundamentam',60),info('titulo','Caso',30),info('objetivo','Objetivo',30),info('pre_condicoes','Pré-condições',30),info('dados_entrada','Dados de entrada',30),info('passos','Passos',40),
      info('resultado_esperado','Resultado esperado',40),info('tipo_cenario','Tipo de cenário',16),
      answer('adequado','Adequado ao requisito?',{width:18,options:['Sim','Não',UNKNOWN],missing:`AND({item}<>"",${blank('adequado')})`}),
      answer('motivo','Motivo, se não',{width:26,options:['Não corresponde ao requisito','Resultado esperado errado','Faltam informações','Outro'],missing:`AND({adequado}="Não",${blank('motivo')})`}),
      answer('justificativa','Justificativa',{width:45,missing:`AND({adequado}="Não",${blank('justificativa')})`})],
    row:({content},segments)=>({requisito:requirementOf(segments,content.segmentos),titulo:content.titulo,objetivo:content.objetivo,pre_condicoes:lines(content.pre_condicoes),dados_entrada:lines(content.dados_entrada),
      passos:lines(content.passos),resultado_esperado:content.resultado_esperado,tipo_cenario:content.tipo_cenario}),
    rules:a=>[...(a.adequado===null ? ['falta o julgamento'] : []),...(a.adequado==='Não' && a.motivo===null ? ['falta o motivo'] : []),...(a.adequado!=='Não' && a.motivo!==null ? ['o motivo só se aplica a "Não"'] : []),
      ...(a.adequado==='Não' && a.justificativa===null ? ['falta a justificativa'] : [])]},
  // "Inconclusiva" é resposta válida: entra na maioria e no denominador, mas não confirma a divergência.
  divergences:{title:'Julgamento das divergências apontadas (QP4)',instructions:guidance('Inconclusiva'),primary:'julgamento',neutral:[],decision:['julgamento','causa'],agreement:['julgamento','causa'],
    columns:()=>[item,info('requisito','Requisito',60),info('caso','Caso de teste',45),info('teste','Teste unitário',70),info('registro','Registro da execução',60),info('parecer','Parecer do avaliador automático',50),info('trecho_log','Trecho do log citado',40),
      answer('julgamento','A divergência se confirma?',{width:20,options:['Confirmada','Não confirmada','Inconclusiva'],missing:`AND({item}<>"",${blank('julgamento')})`}),
      answer('causa','Causa, se confirmada',{width:30,options:[...CAUSES],missing:`AND({julgamento}="Confirmada",${blank('causa')})`}),
      answer('justificativa','Justificativa',{width:45,missing:`AND(OR({julgamento}="Não confirmada",{julgamento}="Inconclusiva"),${blank('justificativa')})`})],
    row:(source,segments)=>{
      const {content,result,code,case_content,case_code}=source,tests=(result.tests ?? []).map(test=>`${test.test_name}: ${test.status}\n${test.observed}`).join('\n');
      const compilation=result.status==='compilation_error' && result.compilation ? `\nCompilação:\n${result.compilation.stdout ?? ''}${result.compilation.stderr ?? ''}` : '';
      return {requisito:requirementOf(segments,[...new Set([content.segmento,...case_content.segmentos].filter(Boolean))]),
        caso:[case_content.titulo,`Pré-condições:\n${lines(case_content.pre_condicoes)}`,`Dados:\n${lines(case_content.dados_entrada)}`,`Passos:\n${lines(case_content.passos)}`,`Resultado esperado: ${case_content.resultado_esperado}`].join('\n'),
        teste:code.replaceAll(testClassName(case_code),'Teste'),registro:[`Situação: ${result.status}`,tests].join('\n').concat(compilation).replaceAll(testClassName(case_code),'Teste'),parecer:content.justificativa,trecho_log:content.trecho_log};
    },
    rules:a=>[...(a.julgamento===null ? ['falta o julgamento'] : []),...(a.julgamento==='Confirmada' && a.causa===null ? ['falta a causa'] : []),
      ...(a.julgamento!=='Confirmada' && a.causa!==null ? ['a causa só se aplica a "Confirmada"'] : []),
      ...(['Não confirmada','Inconclusiva'].includes(a.julgamento) && a.justificativa===null ? ['falta a justificativa'] : [])]},
});
