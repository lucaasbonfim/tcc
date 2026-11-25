import {testClassName} from '../agents/contracts.js';

export const UNKNOWN='Não sei julgar',OUTSIDE='Fora do gabarito';
const info=(key,header,width=40)=>({key,header,kind:'info',width});
const answer=(key,header,extra={})=>({key,header,kind:'answer',...extra});
const item=info('item','Item',10),blank=key=>`{${key}}=""`;
const guidance=unknown=>`Cada linha é um item a julgar. Responda somente nas colunas verdes; células amarelas indicam resposta obrigatória ainda em branco. Julgue pelo requisito e pelas evidências da linha, sem consultar o outro avaliador. Os itens estão em ordem aleatória e a origem não é informada. Use "${unknown}" se as informações não bastarem.`;
const requirementOf=(segments,ids)=>segments.filter(segment=>ids.includes(segment.internal_id)).map(segment=>`[${segment.internal_id}] ${segment.literal_text}`).join('\n\n');
const lines=list=>(list ?? []).map((value,index)=>`${index+1}. ${value}`).join('\n');

// O que cada tipo de rodada mostra e pergunta. `primary` é a resposta usada na concordância; `neutral` são as que
// valem como item não julgado. `rules` confere as respostas de uma linha.
export const JUDGEMENT_KINDS=Object.freeze({
  findings:{title:'Julgamento dos problemas apontados nos requisitos (QP1)',instructions:guidance(UNKNOWN),reference:'requirements',primary:'julgamento',neutral:[UNKNOWN],agreement:['julgamento','item_gabarito'],
    columns:reference=>[item,info('requisito','Segmentos citados',60),info('tipo','Tipo apontado',18),info('descricao','Problema apontado',50),info('justificativa_agente','Justificativa apresentada',40),
      answer('julgamento','Julgamento',{width:18,options:['Correto','Incorreto',UNKNOWN],missing:`AND({item}<>"",${blank('julgamento')})`}),
      answer('item_gabarito','Item do gabarito',{width:18,options:[...reference,OUTSIDE],missing:`AND({julgamento}="Correto",${blank('item_gabarito')})`}),
      answer('justificativa','Justificativa',{width:45,missing:`AND(OR({julgamento}="Incorreto",{item_gabarito}="${OUTSIDE}"),${blank('justificativa')})`})],
    row:(source,segments)=>({requisito:requirementOf(segments,source.segments),tipo:source.kind,descricao:source.description,justificativa_agente:source.justification}),
    rules:a=>[...(a.julgamento===null ? ['falta o julgamento'] : []),...(a.julgamento==='Correto' && a.item_gabarito===null ? ['informe o item do gabarito ou "Fora do gabarito"'] : []),
      ...(a.julgamento!=='Correto' && a.item_gabarito!==null ? ['o item do gabarito só se aplica a "Correto"'] : []),
      ...((a.julgamento==='Incorreto' || a.item_gabarito===OUTSIDE) && a.justificativa===null ? ['falta a justificativa'] : [])]},
  cases:{title:'Julgamento da adequação dos casos de teste (QP2)',instructions:guidance(UNKNOWN),reference:null,primary:'adequado',neutral:[UNKNOWN],agreement:['adequado'],
    columns:()=>[item,info('requisito','Segmentos que fundamentam',60),info('titulo','Caso',30),info('objetivo','Objetivo',30),info('pre_condicoes','Pré-condições',30),info('dados_entrada','Dados de entrada',30),info('passos','Passos',40),
      info('resultado_esperado','Resultado esperado',40),info('tipo_cenario','Tipo de cenário',16),
      answer('adequado','Adequado ao requisito?',{width:18,options:['Sim','Não',UNKNOWN],missing:`AND({item}<>"",${blank('adequado')})`}),
      answer('motivo','Motivo, se não',{width:26,options:['Não corresponde ao requisito','Resultado esperado errado','Faltam informações','Outro'],missing:`AND({adequado}="Não",${blank('motivo')})`}),
      answer('justificativa','Justificativa',{width:45,missing:`AND({adequado}="Não",${blank('justificativa')})`})],
    row:({content},segments)=>({requisito:requirementOf(segments,content.segmentos),titulo:content.titulo,objetivo:content.objetivo,pre_condicoes:lines(content.pre_condicoes),dados_entrada:lines(content.dados_entrada),
      passos:lines(content.passos),resultado_esperado:content.resultado_esperado,tipo_cenario:content.tipo_cenario}),
    rules:a=>[...(a.adequado===null ? ['falta o julgamento'] : []),...(a.adequado==='Não' && a.motivo===null ? ['falta o motivo'] : []),...(a.adequado!=='Não' && a.motivo!==null ? ['o motivo só se aplica a "Não"'] : []),
      ...(a.adequado==='Não' && a.justificativa===null ? ['falta a justificativa'] : [])]},
  divergences:{title:'Revisão das divergências apontadas (QP4)',instructions:guidance('Inconclusivo'),reference:'divergences',primary:'julgamento',neutral:[],agreement:['julgamento','item_gabarito'],
    columns:reference=>[item,info('requisito','Requisito',60),info('caso','Caso de teste',45),info('teste','Teste unitário',70),info('registro','Registro da execução',60),info('parecer','Parecer do avaliador automático',50),info('trecho_log','Trecho do log citado',40),
      answer('julgamento','Julgamento',{width:18,options:['Confirmo','Contesto','Inconclusivo'],missing:`AND({item}<>"",${blank('julgamento')})`}),
      answer('item_gabarito','Item do gabarito',{width:18,options:[...reference,OUTSIDE],missing:`AND({julgamento}="Confirmo",${blank('item_gabarito')})`}),
      answer('justificativa','Justificativa',{width:45,missing:`AND(OR({julgamento}="Contesto",{julgamento}="Inconclusivo",{item_gabarito}="${OUTSIDE}"),${blank('justificativa')})`})],
    row:(source,segments)=>{
      const {content,result,code,case_content,case_code}=source,tests=(result.tests ?? []).map(test=>`${test.test_name}: ${test.status}\n${test.observed}`).join('\n');
      return {requisito:requirementOf(segments,[...new Set([content.segmento,...case_content.segmentos].filter(Boolean))]),
        caso:[case_content.titulo,`Pré-condições:\n${lines(case_content.pre_condicoes)}`,`Dados:\n${lines(case_content.dados_entrada)}`,`Passos:\n${lines(case_content.passos)}`,`Resultado esperado: ${case_content.resultado_esperado}`].join('\n'),
        teste:code.replaceAll(testClassName(case_code),'Teste'),registro:[`Situação: ${result.status}`,tests].join('\n').replaceAll(testClassName(case_code),'Teste'),parecer:content.justificativa,trecho_log:content.trecho_log};
    },
    rules:a=>[...(a.julgamento===null ? ['falta o julgamento'] : []),...(a.julgamento==='Confirmo' && a.item_gabarito===null ? ['informe o item do gabarito ou "Fora do gabarito"'] : []),
      ...(a.julgamento!=='Confirmo' && a.item_gabarito!==null ? ['o item do gabarito só se aplica a "Confirmo"'] : []),
      ...(((a.julgamento!==null && a.julgamento!=='Confirmo') || a.item_gabarito===OUTSIDE) && a.justificativa===null ? ['falta a justificativa'] : [])]},
});
