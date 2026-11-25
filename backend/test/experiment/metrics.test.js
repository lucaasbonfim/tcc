import test from 'node:test';
import assert from 'node:assert/strict';
import {consumption,equivalentCost,PRICES} from '../../src/experiment/metrics/consumption.js';
import {processingTime,stageOf} from '../../src/experiment/metrics/time.js';

const at=seconds=>new Date(Date.parse('2026-11-25T00:00:00Z')+seconds*1000).toISOString();
const step=(key,start,end)=>({key,started_at:at(start),finished_at:at(end)});

test('tempo soma os passos, sem preparação, pausas e esperas por falha',()=>{
  const time=processingTime({execution:{started_at:at(0),finished_at:at(4000)},
    steps:[step('environment',0,100),step('analysis',100,160),step('tests:R1',160,1260),step('review:R1:c0:r0',3000,3030),step('execute:x',3030,3035)],
    pauses:[{reason:'usage_limit',started_at:at(200),finished_at:at(1200)},{reason:'service_failure',started_at:at(5000),finished_at:null}],
    calls:[{started_at:at(110),elapsed_ms:50000,retry_wait_ms:20000},{started_at:at(3001),elapsed_ms:9000,retry_wait_ms:0}]});
  assert.equal(time.preparation_ms,100000);
  // Análise: 60 s menos 20 s de espera. Testes: 1100 s menos 1000 s de pausa. O intervalo até 3000 s, com o processo desligado, não conta.
  assert.deepEqual(time.stages_ms,{preparacao:100000,analise:40000,testes_unitarios:100000,revisao:30000,execucao_dos_testes:5000});
  assert.equal(time.processing_ms,175000);assert.equal(time.service_retry_wait_ms,20000);assert.equal(time.model_calls_ms,39000);
  assert.deepEqual(time.pauses,{usage_limit:{count:1,duration_ms:1000000},service_failure:{count:0,duration_ms:0}});assert.equal(time.elapsed_ms,4000000);
});

test('toda etapa do orquestrador tem um nome',()=>{
  for(const key of ['environment','analysis','cases','context:R1','tests:R1','review:R1:c0:r0','fix:R1:c0:r1','execute:id','evaluate:R1:c0','returns:R1:c1','fix-return:R1:c1'])assert.notEqual(stageOf(key),'outro',key);
});

const call=extra=>({agent:'agent1',task:'analise',status:'completed',format_corrections:0,compactions:0,input_tokens:'1000',output_tokens:'2000',cache_read_tokens:'3000',cache_creation_tokens:'5000',cache_creation_1h_tokens:'4000',auxiliary_usage:{},...extra});

test('consumo separa agentes, tarefas e chamadas auxiliares',()=>{
  const result=consumption([call(),call({agent:'agent2',task:'testes',status:'failed',format_corrections:1}),
    call({agent:'agent2',task:'testes',corrects_call_id:'x',auxiliary_usage:{'claude-haiku-5-5':{inputTokens:50,outputTokens:5}}})],{model:'claude-sonnet-5-5'});
  assert.equal(result.total.calls,3);assert.equal(result.total.failed_calls,1);assert.equal(result.total.format_corrections,2);
  assert.deepEqual([result.total.input_tokens,result.total.cache_write_5m_tokens,result.total.cache_write_1h_tokens],[3000,3000,12000]);
  assert.equal(result.by_agent.agent2.calls,2);assert.equal(result.by_agent_task['agent2/testes'].output_tokens,4000);assert.equal(result.by_task.analise.calls,1);
  assert.deepEqual(result.auxiliary['claude-haiku-5-5'].input_tokens,50);assert.equal(result.auxiliary['claude-haiku-5-5'].equivalent_cost,null);
  assert.equal(Object.values(result.by_agent).reduce((sum,item)=>sum+item.input_tokens,0),result.total.input_tokens);
});

test('custo equivalente usa a tarifa de cada categoria e não estima modelo sem preço',()=>{
  const usage={input_tokens:1e6,output_tokens:1e6,cache_read_tokens:1e6,cache_write_5m_tokens:1e6,cache_write_1h_tokens:1e6};
  assert.equal(equivalentCost(usage,PRICES.models['claude-sonnet-5-5']),18.6);assert.equal(equivalentCost(usage,undefined),null);
  assert.equal(consumption([call({input_tokens:null,output_tokens:null,cache_read_tokens:null,cache_creation_tokens:null,cache_creation_1h_tokens:null})],{model:'claude-sonnet-5-5'}).total.equivalent_cost,0);
  assert.match(PRICES.consulted_at,/^\d{4}-\d{2}-\d{2}$/);
});
