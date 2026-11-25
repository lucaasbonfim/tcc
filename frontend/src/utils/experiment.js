export const CONFIGURATION_LABELS={centralized:'Centralizada',multi_agent:'Multiagente'};
export const SYSTEM_LABELS={original:'Original',modified:'Modificada'};
export const EFFORT_LABELS={low:'Baixo',medium:'Médio',high:'Alto',xhigh:'Muito alto',max:'Máximo'};
export const AGENT_NAMES={agent1:'Agente 1 (requisitos e casos)',agent2:'Agente 2 (testes unitários)',agent3:'Agente 3 (revisão)',agent4:'Agente 4 (avaliação)',central:'Agente centralizado'};
export const TASK_NAMES={analise:'Análise dos requisitos',casos:'Casos de teste',testes:'Testes unitários',revisao:'Revisão dos testes',correcao:'Correção do teste',avaliacao:'Avaliação do resultado',devolucao:'Resposta à devolução'};
export const FINDING_LABELS={ambiguidade:'Ambiguidade',omissao:'Omissão',inconsistencia:'Inconsistência'};
export const CASE_LABELS={elaborated:'Elaborado',not_automatable:'Não automatizável',no_test:'Sem teste produzido',structural_failure:'Saída fora do formato',impediment:'Impedimento',in_review:'Em revisão',withheld:'Retido na revisão',
  released:'Liberado',executed:'Executado',in_correction:'Em correção',closed:'Encerrado',return_refused:'Devolução recusada',unresolved:'Não resolvido',open_at_limit:'Aberto no limite de ciclos'};
export const VERDICT_LABELS={conforme:'Conforme',divergencia:'Divergência',erro_do_teste:'Erro do teste',erro_de_ambiente:'Erro de ambiente',requisito_ambiguo:'Requisito ambíguo',inconclusivo:'Inconclusivo'};
export const RETURN_LABELS={D1:'D1 (não compila)',D2:'D2 (exceção na preparação)',D3:'D3 (resultado esperado do caso)',D4:'D4 (verificação do teste)',D5:'D5 (caso e teste não correspondem)'};
export const ANSWER_LABELS={manter_caso:'Manter o caso',corrigir_caso:'Corrigir o caso',nao_resolvido:'Não resolvido'};
export const RUN_LABELS={executed:'Executado',no_tests:'Nenhum teste encontrado',compilation_error:'Erro de compilação',timeout:'Tempo limite excedido',resource_limit:'Limite de recursos atingido',invalid_report:'Registro inválido',
  cancelled:'Cancelado',infrastructure_error:'Falha de infraestrutura'};
export const STAGE_NAMES={analise:'Análise',casos:'Casos',recuperacao:'Recuperação',testes_unitarios:'Testes unitários',revisao:'Revisão',execucao_dos_testes:'Execução dos testes',avaliacao:'Avaliação',correcao_posterior:'Correção posterior',preparacao:'Preparação do ambiente'};
export const ROUND_LABELS={findings:'Problemas apontados (QP1)',cases:'Adequação dos casos (QP2)',divergences:'Divergências apontadas (QP4)'};
export const REFERENCE_LABELS={requirements:'Problemas nos requisitos (QP1)',divergences:'Divergências (QP4)'};
export const TABLES=[['matriz','Matriz de rastreabilidade'],['qp1_apontamentos','QP1: apontamentos'],['qp2_casos','QP2: casos'],['qp3_testes','QP3: testes'],['qp4_classificacoes','QP4: classificações'],
  ['qp5_tempo','QP5: tempo'],['qp5_consumo','QP5: consumo'],['devolucoes','Devoluções']];

export const isOpen=status=>['pending','running','paused'].includes(status);
export const number=value=>value===null || value===undefined ? '—' : new Intl.NumberFormat('pt-BR').format(value);
export const decimal=(value,digits=3)=>value===null || value===undefined ? '—' : new Intl.NumberFormat('pt-BR',{minimumFractionDigits:digits,maximumFractionDigits:digits}).format(value);
export const percent=value=>value===null || value===undefined ? '—' : `${decimal(value*100,1)}%`;
export const money=value=>value===null || value===undefined ? '—' : `US$\u00a0${decimal(value,4)}`;
export function duration(value) {
  if(value===null || value===undefined)return '—';
  const seconds=Math.round(value/1000),hours=Math.floor(seconds/3600),minutes=Math.floor(seconds%3600/60);
  return hours ? `${hours} h ${minutes} min` : minutes ? `${minutes} min ${seconds%60} s` : `${seconds} s`;
}
