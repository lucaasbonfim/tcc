import test from 'node:test';
import assert from 'node:assert/strict';
import {databaseUrl,withExperiment} from '../../../test-support/experiment-database.js';
import {caseOutput,evaluation,withOrchestrator} from '../../../test-support/experiment-agents.js';
import {createReport} from '../../../src/experiment/metrics/report.js';

const options={skip:!databaseUrl};
const problem={artefato:'teste_unitario',motivo:'x',trechos:[{origem:'teste',texto:'x'}]};
// Um caso devolvido na revisão e depois na avaliação, um não automatizável e um conforme.
const script={
  casos:()=>({casos:[caseOutput({titulo:'=SOMA(A1)'}),caseOutput({automatizavel:false}),caseOutput()],duvidas:[]}),
  revisao:({cases,count,base})=>count===1 ? {revisoes:cases.map((codigo_caso,index)=>({codigo_caso,decisao:index===0 ? 'devolvido' : 'liberado',problemas:index===0 ? [problem] : []}))} : base(),
  avaliacao:({cases,count})=>({avaliacoes:cases.map(code=>count===1 && code.endsWith('C01') ? evaluation(code,'erro_do_teste','D4') : evaluation(code,code.endsWith('C01') ? 'divergencia' : 'conforme'))}),
};
const withReport=action=>withExperiment(context=>withOrchestrator(context,{script},async flow=>{await flow.run();return action({...flow,report:createReport({pool:flow.pool})});}));

test('matriz liga regra, caso, teste, execução e parecer, inclusive versões sem execução',options,()=>withReport(async({report,execution})=>{
  const rows=await report.rows('matriz',[execution.id]);
  assert.deepEqual(rows.map(row=>[row.caso,row.versao_teste,row.ciclo,row.rodada,row.revisao,row.situacao_execucao,row.classificacao,row.devolucao,row.situacao_final]),[
    ['PROJ-R01-C01',1,0,0,'devolvido',undefined,undefined,undefined,'closed'],['PROJ-R01-C01',2,0,1,'liberado','executed','erro_do_teste','D4','closed'],['PROJ-R01-C01',3,1,0,'liberado','executed','divergencia',undefined,'closed'],
    ['PROJ-R01-C02',undefined,undefined,undefined,undefined,undefined,undefined,undefined,'not_automatable'],['PROJ-R01-C03',1,0,0,'liberado','executed','conforme',undefined,'closed']]);
  assert.deepEqual(rows[0].segmentos_da_regra,['PROJ-S001']);assert.deepEqual(rows[0].segmentos_do_caso,['PROJ-S001']);assert.equal(rows[1].teste,'PROJ_R01_C01_Test');
}));

test('dados da QP3 trazem rodadas, ciclos, execuções e a categoria de cada caso',options,()=>withReport(async({report,execution})=>{
  const rows=await report.rows('qp3_testes',[execution.id]);
  assert.deepEqual(rows.map(row=>[row.caso,row.rodadas_antes_da_primeira_execucao,row.ciclos_posteriores,row.execucoes,row.devolucoes_aceitas,row.situacao_final,row.categoria_qp3,row.funcionalidade_ausente]),
    [['PROJ-R01-C01',1,1,2,1,'closed','apos_correcoes',false],['PROJ-R01-C02','',0,0,0,'not_automatable','',false],['PROJ-R01-C03',0,0,1,0,'closed','primeira_tentativa',false]]);
}));

test('teste que não compila por falta da funcionalidade é divergência sem execução concluída',options,()=>withExperiment(context=>withOrchestrator(context,{
  script:{avaliacao:({cases})=>({avaliacoes:cases.map(code=>evaluation(code,'divergencia'))})},
  execute:()=>({status:'compilation_error',tests:[],compilation:{exit_code:1,stdout:'',stderr:'cannot find symbol: method calcularMulta()'},execution:null}),
},async flow=>{
  await flow.run();
  const rows=await createReport({pool:flow.pool}).rows('qp3_testes',[flow.execution.id]);
  assert.ok(rows.length>0);
  for(const row of rows)assert.deepEqual([row.categoria_qp3,row.funcionalidade_ausente,row.classificacao_final],['sem_execucao_concluida',true,'divergencia']);
})));

test('correção depois da primeira execução conta como após correções, e caso aberto no limite fica sem execução concluída',options,()=>withExperiment(context=>withOrchestrator(context,{
  limits:{correction_cycles:1},
  script:{avaliacao:({cases,count})=>({avaliacoes:cases.map(code=>count===1 || code.endsWith('C02') ? evaluation(code,'erro_do_teste','D4') : evaluation(code))})},
},async flow=>{
  await flow.run();
  const rows=await createReport({pool:flow.pool}).rows('qp3_testes',[flow.execution.id]);
  assert.deepEqual(rows.map(row=>[row.caso,row.primeira_execucao,row.testes_produzidos,row.situacao_final,row.categoria_qp3]),
    [['PROJ-R01-C01','executed',2,'closed','apos_correcoes'],['PROJ-R01-C02','executed',2,'open_at_limit','sem_execucao_concluida']]);
})));

test('classificação final, devoluções e consumo são consistentes',options,()=>withReport(async({report,execution})=>{
  const verdicts=await report.rows('qp4_classificacoes',[execution.id]);
  assert.deepEqual(verdicts.map(row=>[row.caso,row.ciclo,row.classificacao,row.final]).sort(),[['PROJ-R01-C01',0,'erro_do_teste',false],['PROJ-R01-C01',1,'divergencia',true],['PROJ-R01-C03',0,'conforme',true]]);
  assert.deepEqual((await report.rows('devolucoes',[execution.id])).map(row=>[row.motivo,row.aceita,row.resposta,row.resolvida]),[['D4',true,'manter_caso',true]]);
  const data=await report.data(execution.id),consumed=await report.rows('qp5_consumo',[execution.id]);
  assert.equal(consumed.reduce((sum,row)=>sum+row.calls,0),data.calls.length);assert.ok(consumed.some(row=>row.agente==='agent1' && row.tarefa==='devolucao'));
  const [time]=await report.rows('qp5_tempo',[execution.id]);
  assert.ok(time.processamento_ms>=0 && time.analise_ms>=0);assert.equal((await report.rows('qp1_apontamentos',[execution.id])).length,1);
}));

test('casos trazem versões inicial e final, e o CSV não vira fórmula',options,()=>withReport(async({report,execution})=>{
  const rows=await report.rows('qp2_casos',[execution.id]);
  assert.ok(rows.every(row=>row.inicial && row.final));
  const csv=await report.csv('qp2_casos',[execution.id]);
  assert.ok(csv.startsWith('﻿"projeto","configuracao"'));assert.ok(csv.includes(`"'=SOMA(A1)"`));
  await assert.rejects(report.csv('gabarito',[execution.id]),/desconhecida/);
  for(const name of report.tableNames)assert.equal(typeof await report.csv(name,[execution.id]),'string',name);
}));
