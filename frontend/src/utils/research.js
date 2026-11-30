export const STATUS_LABELS={pending:'Pendente',running:'Em andamento',paused:'Pausada',completed:'Concluída',failed:'Falhou',invalidated:'Invalidada',cancelled:'Cancelada'};
export const RESULT_LABELS={passed:'Teste aprovado',failed:'Teste reprovado',test_error:'Erro no teste gerado',skipped:'Não executado',inconclusive:'Inconclusivo'};
export function date(value) { return value ? new Intl.DateTimeFormat('pt-BR',{dateStyle:'short',timeStyle:'short'}).format(new Date(value)) : '—'; }
export function shortId(value) { return value?.slice(0,8) || '—'; }
