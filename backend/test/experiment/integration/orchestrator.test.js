import test from 'node:test';
import assert from 'node:assert/strict';
import {databaseUrl,withExperiment} from '../../../test-support/experiment-database.js';
import {caseOutput,evaluation,withOrchestrator} from '../../../test-support/experiment-agents.js';
import {refuseReturn} from '../../../src/experiment/execution/orchestrator.js';

const options={skip:!databaseUrl};
const scenario=(setup,action)=>withExperiment(context=>withOrchestrator(context,setup,action));
const oneCase=()=>({casos:[caseOutput()],duvidas:[]});
const statuses=async cases=>(await cases()).map(item=>[item.code,item.status,item.classification]);
const problem={artefato:'teste_unitario',motivo:'Não examina a regra.',trechos:[{origem:'teste',texto:'x'}]};
const compileError={status:'compilation_error',tests:[],execution:null,compilation:{exit_code:1,stdout:'',stderr:'erro'}};

test('multiagente: quatro sessões, código só depois dos casos e nada do raciocínio no avaliador',options,()=>scenario({},async({run,log,state,cases,tasks,pool,execution,steps})=>{
  await run();
  assert.equal((await state()).status,'completed');
  assert.deepEqual(tasks(),['analise','casos','testes','revisao','avaliacao']);
  assert.deepEqual(await statuses(cases),[['PROJ-R01-C01','closed','conforme'],['PROJ-R01-C02','closed','conforme']]);
  assert.equal(new Set(log.map(item=>item.session)).size,4);assert.equal(log[0].session,log[1].session);
  for(const item of log)assert.equal(item.content.includes('CODIGO-DO-SISTEMA'),!['analise','casos'].includes(item.task),item.task);
  assert.doesNotMatch(log.at(-1).content,/tecnica|automatizavel/);
  assert.equal((await pool.query('SELECT count(*)::int AS n FROM experiment.findings WHERE execution_id=$1',[execution.id])).rows[0].n,1);
  assert.equal((await pool.query('SELECT count(*)::int AS n FROM experiment.doubts WHERE execution_id=$1',[execution.id])).rows[0].n,1);
  assert.ok((await steps()).includes('context:PROJ-R01'));
}));

test('centralizada: uma sessão para análise, casos, testes e revisão; avaliador separado',options,()=>scenario({configuration:'centralized'},async({run,log,tasks,cases})=>{
  await run();
  assert.deepEqual(tasks(),['analise','casos','testes','revisao','avaliacao']);
  assert.equal(new Set(log.slice(0,4).map(item=>item.session)).size,1);assert.notEqual(log[4].session,log[0].session);assert.equal(log[4].resume,false);
  assert.deepEqual((await statuses(cases)).map(item=>item[1]),['closed','closed']);
}));

test('revisão devolve, corrige e respeita o limite de rodadas',options,()=>scenario({script:{casos:oneCase,
  revisao:({cases,count})=>({revisoes:cases.map(codigo_caso=>({codigo_caso,decisao:'devolvido',problemas:[{...problem,motivo:`Problema ${count}`}]}))})}},async({run,tasks,cases,log,pool,execution,runs})=>{
  await run();
  assert.deepEqual(tasks(),['analise','casos','testes','revisao','correcao','revisao','correcao','revisao']);
  assert.deepEqual(await statuses(cases),[['PROJ-R01-C01','withheld',null]]);assert.equal(runs.length,0);
  assert.match(log.find(item=>item.task==='correcao').content,/Problema 1/);
  const versions=(await pool.query('SELECT t.version,t.cycle,t.round FROM experiment.unit_tests t JOIN experiment.cases c ON c.id=t.case_id WHERE c.execution_id=$1 ORDER BY t.version',[execution.id])).rows;
  assert.deepEqual(versions.map(row=>[row.version,row.cycle,row.round]),[[1,0,0],[2,0,1],[3,0,2]]);
}));

test('devolução corrigida volta pelo caminho completo e conta como resolvida',options,()=>scenario({script:{casos:oneCase,
  avaliacao:({cases,count})=>({avaliacoes:cases.map(code=>count===1 ? evaluation(code,'erro_do_teste','D4') : evaluation(code,'divergencia'))}),
  devolucao:({requested})=>({respostas:requested.map(codigo_caso=>({codigo_caso,acao:'corrigir_caso',orientacao:null,caso:(({id_regra,...rest})=>rest)(caseOutput({titulo:'Corrigido'})),fundamento:{segmento:'PROJ-S001',trecho:'x'}}))})}},
async({run,tasks,cases,log,pool,execution,runs})=>{
  await run();
  assert.deepEqual(tasks(),['analise','casos','testes','revisao','avaliacao','devolucao','correcao','revisao','avaliacao']);
  assert.deepEqual(await statuses(cases),[['PROJ-R01-C01','closed','divergencia']]);assert.equal(runs.length,2);
  const [current]=await cases();assert.equal(current.version,2);assert.equal(current.content.titulo,'Corrigido');
  assert.ok(!log.find(item=>item.task==='devolucao').content.includes('CODIGO-DO-SISTEMA'));
  const returns=(await pool.query('SELECT r.* FROM experiment.returns r JOIN experiment.cases c ON c.id=r.case_id WHERE c.execution_id=$1',[execution.id])).rows;
  assert.deepEqual(returns.map(row=>[row.reason,row.cycle,row.accepted,row.answer,row.resolved]),[['D4',1,true,'corrigir_caso',true]]);
}));

test('divergência nunca volta e erro do teste para no limite de ciclos',options,()=>scenario({script:{casos:oneCase,
  avaliacao:({cases})=>({avaliacoes:cases.map(code=>evaluation(code,'erro_do_teste','D3'))})}},async({run,tasks,cases,pool,execution})=>{
  await run();
  assert.equal(tasks().filter(task=>task==='devolucao').length,2);assert.equal(tasks().filter(task=>task==='avaliacao').length,3);
  assert.deepEqual(await statuses(cases),[['PROJ-R01-C01','open_at_limit','erro_do_teste']]);
  const returns=(await pool.query('SELECT r.* FROM experiment.returns r JOIN experiment.cases c ON c.id=r.case_id WHERE c.execution_id=$1 ORDER BY r.cycle',[execution.id])).rows;
  assert.deepEqual(returns.map(row=>[row.cycle,row.accepted,row.resolved,row.refusal]),[[1,true,false,null],[2,true,false,null],[3,false,null,'limite de ciclos atingido']]);
}));

test('devolução incompatível com o registro é recusada e não abre ciclo',options,()=>scenario({script:{casos:oneCase,
  avaliacao:({cases})=>({avaliacoes:cases.map(code=>evaluation(code,'erro_do_teste','D1'))})}},async({run,tasks,cases})=>{
  await run();
  assert.ok(!tasks().includes('devolucao'));
  const [item]=await cases();assert.deepEqual([item.status,item.status_reason],['return_refused','D1 sem erro de compilação no registro']);
}));

test('compatibilidade entre motivo e registro',()=>{
  const executed={status:'executed',tests:[{status:'failed'}]},broken={status:'executed',tests:[{status:'test_error'}]};
  assert.equal(refuseReturn('D1',compileError),null);assert.match(refuseReturn('D4',compileError),/não compilou/);
  assert.match(refuseReturn('D2',executed),/exceção/);assert.equal(refuseReturn('D2',broken),null);
  assert.equal(refuseReturn('D5',executed),null);assert.match(refuseReturn('D3',{status:'timeout',tests:[]}),/sem resultado/);
});

test('casos não automatizáveis, sem teste e sem solução têm encerramento próprio',options,()=>scenario({script:{
  casos:()=>({casos:[caseOutput(),caseOutput({automatizavel:false,automatizacao_justificativa:'Tela.'}),caseOutput()],duvidas:[]}),
  testes:({cases,base})=>({testes:base().testes.map((item,index)=>index===0 ? {...item,codigo:null,impedimento:'Método privado.'} : item)}),
  avaliacao:({cases})=>({avaliacoes:cases.map(code=>evaluation(code,'erro_do_teste','D3'))}),
  devolucao:({requested})=>({respostas:requested.map(codigo_caso=>({codigo_caso,acao:'nao_resolvido',orientacao:null,caso:null,fundamento:null}))})}},async({run,cases})=>{
  await run();
  assert.deepEqual((await cases()).map(item=>[item.code,item.status,item.status_reason]),[['PROJ-R01-C01','no_test','Método privado.'],['PROJ-R01-C02','not_automatable','Tela.'],
    ['PROJ-R01-C03','unresolved','Sem solução com os requisitos recebidos.']]);
}));

test('saída inválida depois das correções vira falha estrutural e a execução continua',options,()=>scenario({script:{testes:()=>({failure:'format_exhausted',output:null,format_errors:['a','b','c']})}},async({run,state,cases,steps})=>{
  await run();
  assert.equal((await state()).status,'completed');
  assert.deepEqual((await cases()).map(item=>[item.status,item.status_reason]),[['structural_failure','a; b; c'],['structural_failure','a; b; c']]);
  assert.ok(!(await steps()).some(key=>key.startsWith('execute:')));
}));

test('queda no meio é retomada sem repetir o que já foi feito',options,()=>{
  let broken=true;
  return scenario({execute:async(_request,count)=>{if(broken && count===2)throw new Error('queda simulada');}},async({run,state,tasks,runs,pool,execution,cases})=>{
    await assert.rejects(run(),/queda simulada/);assert.equal((await state()).status,'failed');
    const before=tasks().length;broken=false;
    await pool.query("UPDATE experiment.executions SET status='running',status_reason=NULL,finished_at=NULL WHERE id=$1",[execution.id]);
    await run();
    assert.deepEqual(tasks().slice(before),['avaliacao']);assert.equal(runs.length,3);
    assert.deepEqual((await statuses(cases)).map(item=>item[1]),['closed','closed']);
  });
});

test('limite da assinatura pausa e continua; modelo divergente invalida',options,()=>scenario({script:{testes:({count,base})=>count===1 ? {failure:'usage_limit',output:null,rate_limit:{resets_at:null}} : base()}},async({run,state,pool,execution})=>{
  await run();assert.equal((await state()).status,'completed');
  const pauses=(await pool.query('SELECT reason FROM experiment.execution_pauses WHERE execution_id=$1',[execution.id])).rows;
  assert.deepEqual(pauses.map(row=>row.reason),['usage_limit']);
}).then(()=>scenario({script:{revisao:()=>({failure:'model_mismatch',output:null,response_models:['claude-opus-5-5']})}},async({run,state})=>{
  await assert.rejects(run(),/model_mismatch/);assert.deepEqual([(await state()).status,(await state()).status_reason],['invalidated','model_mismatch']);
})));

test('cancelamento para entre os passos',options,()=>scenario({script:{casos:async({base})=>base()}},async({run,pool,execution,state,tasks})=>{
  const original=pool.query.bind(pool);
  const pending=run();
  await original("SELECT 1");
  await original("UPDATE experiment.executions SET status='cancelled' WHERE id=$1",[execution.id]).catch(()=>{});
  await pending.catch(()=>{});
  assert.equal((await state()).status,'cancelled');assert.ok(!tasks().includes('avaliacao'));
}));
