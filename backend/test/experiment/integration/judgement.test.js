import test from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import {databaseUrl,withExperiment} from '../../../test-support/experiment-database.js';
import {caseOutput,evaluation,withOrchestrator} from '../../../test-support/experiment-agents.js';
import {JUDGEMENT_KINDS} from '../../../src/experiment/judgement/kinds.js';
import {createJudgementService,majority} from '../../../src/experiment/judgement/rounds.js';
import {shuffle} from '../../../src/experiment/judgement/shuffle.js';

const options={skip:!databaseUrl};
const finding=(descricao)=>({tipo:'omissao',segmentos:['PROJ-S001'],descricao,justificativa:'j'});
const script={analise:()=>({apontamentos:['A','B','C','D'].map(finding),duvidas:[]}),casos:()=>({casos:[caseOutput({titulo:'Um'}),caseOutput({titulo:'Dois'})],duvidas:[]}),
  avaliacao:({cases})=>({avaliacoes:cases.map((code,index)=>evaluation(code,index===0 ? 'divergencia' : 'conforme'))})};
const JUDGES=['A1','A2','A3'];
const withJudgement=action=>withExperiment(context=>withOrchestrator(context,{script},async flow=>{
  await flow.run();
  const service=createJudgementService({pool:flow.pool,store:context.store}),project=context.project.id;
  const create=(kind,extra={})=>service.create(project,{kind,name:'Rodada',judges:JUDGES,execution_ids:[flow.execution.id],...extra});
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
const QUESTION='O problema se confirma?';
const yes={[QUESTION]:'Confirmado'},no={[QUESTION]:'Não confirmado','Justificativa':'x'},unknown={[QUESTION]:'Não sei julgar'};

test('maioria das respostas válidas decide; sem maioria, o item vai para a discussão',()=>{
  const {findings,divergences}=JUDGEMENT_KINDS,j=julgamento=>({julgamento});
  assert.deepEqual(majority([j('Confirmado'),j('Confirmado'),j('Confirmado')],findings),{answers:{julgamento:'Confirmado'},unanimous:true});
  assert.deepEqual(majority([j('Confirmado'),j('Não confirmado'),j('Confirmado')],findings),{answers:{julgamento:'Confirmado'},unanimous:false});
  assert.equal(majority([j('Confirmado'),j('Não confirmado'),j('Não sei julgar')],findings),null);
  assert.equal(majority([j('Confirmado'),j('Não sei julgar'),null],findings),null);
  assert.deepEqual(majority([j('Confirmado'),j('Confirmado'),j('Não sei julgar')],findings)?.answers,{julgamento:'Confirmado'});
  // Nas divergências, a causa faz parte da decisão, e "Inconclusiva" é resposta válida.
  const d=(julgamento,causa=null)=>({julgamento,causa});
  assert.equal(majority([d('Confirmada','Defeito no código'),d('Confirmada','Funcionalidade não implementada'),d('Inconclusiva')],divergences),null);
  assert.deepEqual(majority([d('Inconclusiva'),d('Inconclusiva'),d('Confirmada','Defeito no código')],divergences)?.answers,{julgamento:'Inconclusiva',causa:null});
});

test('planilha não revela configuração nem execução, e embaralha os itens',options,()=>withJudgement(async({service,project,create,execution})=>{
  for(const kind of ['findings','cases','divergences']) {
    const round=await create(kind),workbook=new ExcelJS.Workbook();await workbook.xlsx.load(await service.workbook(project,round.id,'A1'));
    const content=JSON.stringify(workbook.worksheets.map(sheet=>sheet.getSheetValues()));
    for(const secret of ['multi_agent','centralized',execution.id,'PROJ-R01-C01','PROJ_R01_C01','gabarito'])assert.ok(!content.includes(secret),`${kind}: ${secret}`);
    assert.ok(!workbook.worksheets.some(sheet=>/gabarito/i.test(sheet.name)),`${kind}: sem aba de gabarito`);
  }
  let calls=0;assert.deepEqual(shuffle([1,2,3,4],limit=>{calls++;return limit-1;}),[1,2,3,4]);assert.equal(calls,3);
  assert.deepEqual(shuffle([1,2,3],()=>0),[2,3,1]);
}));

test('concordância vem dos julgamentos individuais e só os itens sem maioria são discutidos',options,()=>withJudgement(async({service,project,create,answer})=>{
  const round=await create('findings');
  const decide={A1:{A:yes,B:yes,C:no,D:yes},A2:{A:yes,B:no,C:no,D:unknown},A3:{A:yes,B:unknown,C:yes,D:no}};
  const partial=await answer(round,'A1',row=>decide.A1[row['Problema apontado']]);
  assert.deepEqual(partial.missing_judges,['A2','A3']);assert.equal(partial.agreement,null);
  await assert.rejects(service.discussion(project,round.id),/Aguardando as respostas de: A2, A3/);
  await answer(round,'A2',row=>decide.A2[row['Problema apontado']]);
  const done=await answer(round,'A3',row=>decide.A3[row['Problema apontado']]);
  // A: três iguais; B e D: duas respostas válidas diferentes; C: maioria "Não confirmado".
  assert.deepEqual([done.agreement.julgamento.compared,done.agreement.julgamento.agreed,done.agreement.julgamento.not_compared],[4,1,0]);
  assert.equal(done.to_discuss,2);assert.equal(done.finished,false);
  await assert.rejects(service.results(project,round.id),/só é revelada depois/);
  const discussed=await service.discussion(project,round.id),labels=discussed.map(item=>item.content.find(entry=>entry.label==='Problema apontado').value).sort();
  assert.deepEqual(labels,['B','D']);assert.deepEqual(discussed[0].answers.map(value=>value.judge),JUDGES);
  assert.deepEqual(discussed[0].questions.map(question=>question.key),['julgamento']);

  const code=label=>discussed.find(item=>item.content.some(entry=>entry.value===label)).code;
  await assert.rejects(service.consolidate(project,round.id,code('B'),{answers:{julgamento:'Talvez'},justification:'x'}),/opção inválida/);
  await service.consolidate(project,round.id,code('B'),{answers:{julgamento:'Confirmado'},justification:'Reunião.'});
  const finished=await service.consolidate(project,round.id,code('D'),{answers:{julgamento:'Não confirmado'},justification:'Não procede.'});
  assert.equal(finished.finished,true);

  assert.match(await service.csv(project,round.id),/configuracao/);
  const results=await service.results(project,round.id);
  assert.ok(results.every(row=>!('versao_sistema' in row) && !('item_gabarito' in row)));
  assert.deepEqual(results.map(row=>row.decisao).sort(),['consolidada','consolidada','maioria','unanimidade']);
  assert.equal(results[0].configuracao,'multi_agent');assert.deepEqual(Object.keys(results[0]).filter(key=>key.startsWith('julgamento_')),['julgamento_A1','julgamento_A2','julgamento_A3']);
  assert.deepEqual(results.filter(row=>row.decisao==='maioria').map(row=>row.julgamento),['Não confirmado']);
  const majorityItem=results.find(row=>row.decisao==='maioria');
  await assert.rejects(service.consolidate(project,round.id,majorityItem.item,{answers:{julgamento:'Confirmado'},justification:'x'}),/decidido pela maioria/);
}));

test('respostas não são importadas duas vezes, de outro avaliador ou incompletas',options,()=>withJudgement(async({service,project,create,answer,pool})=>{
  const round=await create('cases'),fit=()=>({'Adequado ao requisito?':'Sim'});
  assert.deepEqual(round.parameters,{items:2,case_version:'final'});
  await assert.rejects(answer(round,'A1',()=>({'Adequado ao requisito?':'Não'})),/falta o motivo[\s\S]*falta a justificativa/);
  await assert.rejects(service.importAnswers(project,round.id,'A2',await service.workbook(project,round.id,'A1')),/outro avaliador/);
  await answer(round,'A1',fit);await assert.rejects(answer(round,'A1',fit),/já foram importadas/);
  await assert.rejects(service.workbook(project,round.id,'A9'),/desconhecido/);
  await assert.rejects(pool.query('UPDATE experiment.judgements SET answers=answers'),/preservado/);
}));

test('divergência confirmada exige a causa, e a maioria decide também a causa',options,()=>withJudgement(async({create,answer,service,project})=>{
  const round=await create('divergences');assert.equal(round.items,1);
  const QUESTION_D='A divergência se confirma?',CAUSE='Causa, se confirmada';
  await assert.rejects(answer(round,'A1',()=>({[QUESTION_D]:'Confirmada'})),/falta a causa/);
  await assert.rejects(answer(round,'A1',()=>({[QUESTION_D]:'Inconclusiva'})),/falta a justificativa/);
  const confirmed=()=>({[QUESTION_D]:'Confirmada',[CAUSE]:'Funcionalidade não implementada'});
  await answer(round,'A1',confirmed);await answer(round,'A2',confirmed);
  const done=await answer(round,'A3',()=>({[QUESTION_D]:'Inconclusiva','Justificativa':'Faltam evidências.'}));
  assert.equal(done.finished,true);assert.deepEqual(Object.keys(done.agreement),['julgamento','causa']);
  const [row]=await service.results(project,round.id);
  assert.deepEqual([row.decisao,row.julgamento,row.causa,row.causa_A3],['maioria','Confirmada','Funcionalidade não implementada','']);
}));

test('recusa avaliadores, execuções e tipos inválidos',options,()=>withJudgement(async({create,execution,pool,project})=>{
  await assert.rejects(create('findings',{judges:['A1']}),/2 a 10/);await assert.rejects(create('findings',{judges:['A1','A1']}),/sem repetir/);
  await assert.rejects(create('outro'),/desconhecido/);await assert.rejects(create('findings',{execution_ids:[project]}),/outro projeto/);
  await pool.query("UPDATE experiment.executions SET status='failed' WHERE id=$1",[execution.id]);
  await assert.rejects(create('findings'),/concluídas/);
}));
