import test from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import {databaseUrl,withExperiment} from '../../../test-support/experiment-database.js';
import {caseOutput,evaluation,withOrchestrator} from '../../../test-support/experiment-agents.js';
import {createJudgementService} from '../../../src/experiment/judgement/rounds.js';
import {shuffle} from '../../../src/experiment/judgement/shuffle.js';

const options={skip:!databaseUrl};
const finding=(descricao)=>({tipo:'omissao',segmentos:['PROJ-S001'],descricao,justificativa:'j'});
const script={analise:()=>({apontamentos:['A','B','C','D'].map(finding),duvidas:[]}),casos:()=>({casos:[caseOutput({titulo:'Um'}),caseOutput({titulo:'Dois'})],duvidas:[]}),
  avaliacao:({cases})=>({avaliacoes:cases.map((code,index)=>evaluation(code,index===0 ? 'divergencia' : 'conforme'))})};
const withJudgement=action=>withExperiment(context=>withOrchestrator(context,{script},async flow=>{
  await flow.run();
  const references={items:async(_project,kind)=>(kind==='requirements' ? ['P01','P02'] : ['V01']).map(code=>({code,content:{segmentos:['PROJ-S001'],justificativa:'x',origem:'defeito_inserido',id_defeito:'DEF-SEGREDO'}}))};
  const service=createJudgementService({pool:flow.pool,store:context.store,references}),project=context.project.id;
  const create=(kind,extra={})=>service.create(project,{kind,name:'Rodada',judges:['A1','A2'],execution_ids:[flow.execution.id],...extra});
  // Preenche a planilha de um avaliador com uma função que recebe a linha.
  const answer=async(round,judge,decide)=>{
    const workbook=new ExcelJS.Workbook();await workbook.xlsx.load(await service.workbook(project,round.id,judge));
    const sheet=workbook.getWorksheet('Julgamento'),headers=sheet.getRow(5).values;
    sheet.eachRow((row,number)=>{
      if(number<=5)return;
      const values=Object.fromEntries(headers.slice(1).map((header,index)=>[header,row.getCell(index+1).value]));
      for(const [header,value] of Object.entries(decide(values)))row.getCell(headers.indexOf(header)).value=value;
    });
    return service.importAnswers(project,round.id,judge,Buffer.from(await workbook.xlsx.writeBuffer()));
  };
  return action({...flow,service,project,create,answer});
}));
const correct=item=>({'Julgamento':'Correto','Item do gabarito':item}),wrong={'Julgamento':'Incorreto','Justificativa':'x'};

test('planilha não revela configuração, execução nem defeito, e embaralha os itens',options,()=>withJudgement(async({service,project,create,execution})=>{
  for(const kind of ['findings','cases','divergences']) {
    const round=await create(kind,{case_version:'final'}),workbook=new ExcelJS.Workbook();await workbook.xlsx.load(await service.workbook(project,round.id,'A1'));
    const content=JSON.stringify(workbook.worksheets.map(sheet=>sheet.getSheetValues()));
    for(const secret of ['multi_agent','centralized',execution.id,'DEF-SEGREDO','defeito_inserido','PROJ-R01-C01','PROJ_R01_C01'])assert.ok(!content.includes(secret),`${kind}: ${secret}`);
  }
  let calls=0;assert.deepEqual(shuffle([1,2,3,4],limit=>{calls++;return limit-1;}),[1,2,3,4]);assert.equal(calls,3);
  assert.deepEqual(shuffle([1,2,3],()=>0),[2,3,1]);
}));

test('concordância vem dos julgamentos individuais e só as discordâncias são discutidas',options,()=>withJudgement(async({service,project,create,answer})=>{
  const round=await create('findings');
  const a1=row=>({A:correct('P01'),B:correct('P01'),C:wrong,D:correct('P02')})[row['Problema apontado']];
  const a2=row=>({A:correct('P01'),B:wrong,C:wrong,D:{'Julgamento':'Não sei julgar'}})[row['Problema apontado']];
  const partial=await answer(round,'A1',a1);
  assert.deepEqual(partial.missing_judges,['A2']);assert.equal(partial.agreement,null);
  await assert.rejects(service.discussion(project,round.id),/Aguardando as respostas de: A2/);
  const done=await answer(round,'A2',a2);
  assert.deepEqual([done.agreement.julgamento.compared,done.agreement.julgamento.agreed,done.agreement.julgamento.not_compared],[3,2,1]);
  assert.equal(done.to_discuss,2);assert.equal(done.finished,false);
  await assert.rejects(service.results(project,round.id),/só é revelada depois/);
  const discussed=await service.discussion(project,round.id),labels=discussed.map(item=>item.content.find(entry=>entry.label==='Problema apontado').value).sort();
  assert.deepEqual(labels,['B','D']);assert.deepEqual(discussed[0].answers.map(value=>value.judge),['A1','A2']);

  const code=label=>discussed.find(item=>item.content.some(entry=>entry.value===label)).code;
  await assert.rejects(service.consolidate(project,round.id,code('B'),{answers:{julgamento:'Talvez'},justification:'x'}),/opção inválida/);
  await assert.rejects(service.consolidate(project,round.id,code('B'),{answers:{julgamento:'Correto'},justification:'x'}),/item do gabarito/);
  await service.consolidate(project,round.id,code('B'),{answers:{julgamento:'Correto',item_gabarito:'P01'},justification:'Reunião.'});
  const finished=await service.consolidate(project,round.id,code('D'),{answers:{julgamento:'Correto',item_gabarito:'Fora do gabarito'},justification:'Problema real, não previsto.'});
  assert.deepEqual([finished.finished,finished.agreement.julgamento.agreed],[true,2]);

  assert.match(await service.csv(project,round.id),/configuracao/);
  const results=await service.results(project,round.id),summary=results.map(row=>[row.decisao,row.julgamento,row.item_gabarito,row.fora_do_gabarito]);
  assert.equal(results.filter(row=>row.repete_na_execucao).length,1);assert.equal(results[0].configuracao,'multi_agent');
  assert.deepEqual(summary.filter(row=>row[0]==='consolidada').map(row=>row[2]).sort(),['Fora do gabarito','P01']);
  assert.equal(summary.filter(row=>row[1]==='Incorreto').length,1);
}));

test('respostas não são importadas duas vezes, de outro avaliador ou incompletas',options,()=>withJudgement(async({service,project,create,answer,pool})=>{
  const round=await create('cases',{case_version:'initial'}),yes=()=>({'Adequado ao requisito?':'Sim'});
  await assert.rejects(answer(round,'A1',()=>({'Adequado ao requisito?':'Não'})),/falta o motivo[\s\S]*falta a justificativa/);
  await assert.rejects(service.importAnswers(project,round.id,'A2',await service.workbook(project,round.id,'A1')),/outro avaliador/);
  await answer(round,'A1',yes);await assert.rejects(answer(round,'A1',yes),/já foram importadas/);
  await assert.rejects(service.workbook(project,round.id,'A9'),/desconhecido/);
  await assert.rejects(pool.query('UPDATE experiment.judgements SET answers=answers'),/preservado/);
}));

test('amostra, versão dos casos e divergências finais',options,()=>withJudgement(async({create,answer,service,project})=>{
  const sample=await create('findings',{sample:2});assert.deepEqual(sample.parameters,{population:4,selected:2,sampled:true});
  await assert.rejects(create('cases'),/versão dos casos/);
  const divergences=await create('divergences');assert.equal(divergences.items,1);
  const yes=()=>({'Julgamento':'Confirmo','Item do gabarito':'V01'});
  await answer(divergences,'A1',yes);assert.equal((await answer(divergences,'A2',yes)).finished,true);
  assert.equal((await service.results(project,divergences.id))[0].decisao,'concordancia');
}));

test('recusa avaliadores, execuções e tipos inválidos',options,()=>withJudgement(async({create,execution,pool,project})=>{
  await assert.rejects(create('findings',{judges:['A1']}),/2 a 10/);await assert.rejects(create('findings',{judges:['A1','A1']}),/sem repetir/);
  await assert.rejects(create('outro'),/desconhecido/);await assert.rejects(create('findings',{execution_ids:[project]}),/outro projeto/);
  await pool.query("UPDATE experiment.executions SET status='failed' WHERE id=$1",[execution.id]);
  await assert.rejects(create('findings'),/concluídas/);
}));
