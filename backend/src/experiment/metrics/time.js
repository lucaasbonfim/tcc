const STAGES=Object.freeze([[/^environment$/,'preparacao'],[/^analysis$/,'analise'],[/^cases$/,'casos'],[/^context:/,'recuperacao'],[/^tests:/,'testes_unitarios'],[/^(review|fix):/,'revisao'],
  [/^execute:/,'execucao_dos_testes'],[/^evaluate:/,'avaliacao'],[/^(returns|fix-return):/,'correcao_posterior']]);
export const stageOf=key=>STAGES.find(([pattern])=>pattern.test(key))?.[1] ?? 'outro';
const ms=value=>Date.parse(value),overlap=(start,end,from,to)=>Math.max(0,Math.min(end,to)-Math.max(start,from));

// Soma dos passos concluídos, sem as pausas e as esperas por falha do serviço. Somar os passos, e não a
// diferença entre início e fim, deixa de fora o período em que o processo esteve desligado. A preparação do
// ambiente (índices e imagem) é reaproveitada entre repetições e fica separada.
export function processingTime({execution,steps,pauses,calls}) {
  const closed=pauses.filter(pause=>pause.finished_at),stages={};
  let total=0,preparation=0,waits=0;
  for(const step of steps) {
    const start=ms(step.started_at),end=ms(step.finished_at);
    const paused=closed.reduce((sum,pause)=>sum+overlap(start,end,ms(pause.started_at),ms(pause.finished_at)),0);
    const retries=calls.filter(call=>ms(call.started_at)>=start && ms(call.started_at)<=end).reduce((sum,call)=>sum+Number(call.retry_wait_ms ?? 0),0);
    const active=Math.max(0,end-start-paused-retries),stage=stageOf(step.key);
    stages[stage]=(stages[stage] ?? 0)+active;
    if(stage==='preparacao')preparation+=active;else{total+=active;waits+=retries;}
  }
  const byReason=reason=>closed.filter(pause=>pause.reason===reason);
  const duration=list=>list.reduce((sum,pause)=>sum+ms(pause.finished_at)-ms(pause.started_at),0);
  return {processing_ms:total,preparation_ms:preparation,stages_ms:stages,
    model_calls_ms:calls.reduce((sum,call)=>sum+Number(call.elapsed_ms ?? 0)-Number(call.retry_wait_ms ?? 0),0),service_retry_wait_ms:waits,
    pauses:Object.fromEntries(['usage_limit','service_failure'].map(reason=>[reason,{count:byReason(reason).length,duration_ms:duration(byReason(reason))}])),
    elapsed_ms:execution.finished_at && execution.started_at ? ms(execution.finished_at)-ms(execution.started_at) : null};
}
