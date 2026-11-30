import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import ExcelJS from 'exceljs';
import {databaseUrl,withExperiment} from '../../../test-support/experiment-database.js';
import {withOrchestrator} from '../../../test-support/experiment-agents.js';
import {createExecutionService} from '../../../src/experiment/execution/executions.js';
import {createPauseControl} from '../../../src/experiment/execution/pauses.js';
import {createQueue} from '../../../src/experiment/execution/queue.js';
import {createExecutionSettings} from '../../../src/experiment/execution/settings.js';
import {createReport} from '../../../src/experiment/metrics/report.js';
import {createExperimentRouter} from '../../../src/experiment/http/routes.js';
import {errorHandler} from '../../../src/middlewares/errorHandler.js';

const options={skip:!databaseUrl};
const withApi=action=>withExperiment(context=>withOrchestrator(context,{},async flow=>{
  const {pool}=flow,pass=(_request,_response,next)=>next(),environment=async()=>({claudeCodeVersion:'2.1.330',application:{commit:'c'.repeat(40),modified:false},embedding:{model:'s',digest:'digest-1'}});
  const executions=createExecutionService({pool,settings:createExecutionSettings({pool,environment}),queue:createQueue({pool,pauses:createPauseControl({pool}),run:async()=>{}}),report:createReport({pool})});
  const app=express();app.use(express.json());app.use(createExperimentRouter({segmentSets:{},executions,authorize:pass,origin:pass}));app.use(errorHandler);
  const server=app.listen(0),base=`http://127.0.0.1:${server.address().port}/projects/${context.project.id}`;
  const call=async(path,method='GET',body)=>{const response=await fetch(base+path,{method,headers:{'Content-Type':'application/json'},body:body && JSON.stringify(body)});return {status:response.status,type:response.headers.get('content-type'),text:await response.text()};};
  try{return await action({...flow,context,call,base:()=>base,json:async(...args)=>JSON.parse((await call(...args)).text).data});}finally{server.close();}
}));

test('lista o andamento, detalha e exporta',options,()=>withApi(async({run,execution,call,json,base})=>{
  assert.equal((await json('/executions'))[0].status,'pending');
  // Sem execução concluída, a tabela sai vazia (o leitor de texto descarta a marca inicial do arquivo).
  assert.equal((await call('/tables/matriz.csv')).text,'');
  await run();
  const [listed]=await json('/executions');
  assert.deepEqual([listed.status,listed.cases,listed.finished_cases],['completed',2,2]);
  assert.equal((await json(`/executions/${execution.id}`)).findings.length,1);
  const csv=await call('/tables/qp3_testes.csv');
  assert.match(csv.type,/text\/csv/);assert.equal(csv.text.split('\r\n').length,3);
  const exported=await call(`/executions/${execution.id}/export.json`);assert.equal(JSON.parse(exported.text).cases.length,2);
  assert.equal((await call(`/tables/qp5_tempo.csv?executions=${execution.id}`)).status,200);
  // A planilha reúne as mesmas tabelas, uma por aba, com a execução escolhida.
  const response=await fetch(`${base()}/tables.xlsx?executions=${execution.id}`),workbook=new ExcelJS.Workbook();
  assert.match(response.headers.get('content-type'),/spreadsheetml/);await workbook.xlsx.load(Buffer.from(await response.arrayBuffer()));
  assert.deepEqual(workbook.worksheets.map(sheet=>sheet.name),['Execuções','Matriz','QP1 apontamentos','QP2 casos','QP3 testes','QP4 classificações','QP5 tempo','QP5 consumo','Devoluções']);
  assert.equal(workbook.getWorksheet('QP3 testes').rowCount,3);assert.equal(workbook.getWorksheet('Execuções').getCell('B2').value,'multi_agent');
}));

test('cria repetições e recusa conjunto, projeto ou tabela de fora',options,()=>withApi(async({execution,call,json,context})=>{
  const input={segment_set_id:execution.segment_set_id,code_version_id:execution.code_version_id,repetitions:2,effort:'medium',review_rounds:2,correction_cycles:3,retrieved_segments:5,retrieved_code_units:5};
  assert.equal((await json('/executions','POST',input)).length,4);
  assert.equal((await call('/executions','POST',{...input,segment_set_id:context.project.id})).status,404);
  assert.equal((await call('/executions','POST',{...input,segment_set_id:'x'})).status,400);
  assert.equal((await call('/executions','POST',{...input,effort:'x'})).status,422);
  assert.equal((await call('/tables/segredos.csv')).status,404);
  assert.equal((await call(`/executions/${context.project.id}`)).status,404);
  assert.equal((await call(`/tables/matriz.csv?executions=${context.project.id}`)).status,404);
}));

test('cancela e retoma somente quando o estado permite',options,()=>withApi(async({execution,call,pool})=>{
  assert.equal((await call(`/executions/${execution.id}/retry`,'POST')).status,409);
  assert.equal((await call(`/executions/${execution.id}/cancel`,'POST')).status,200);
  assert.equal((await call(`/executions/${execution.id}/cancel`,'POST')).status,409);
  await pool.query("UPDATE experiment.executions SET status='failed' WHERE id=$1",[execution.id]);
  assert.equal((await call(`/executions/${execution.id}/retry`,'POST')).status,200);
}));

test('refaz invalidada ou cancelada com o mesmo número, uma vez só',options,()=>withApi(async({execution,call,json,pool})=>{
  assert.equal((await call(`/executions/${execution.id}/redo`,'POST')).status,409);
  await pool.query("UPDATE experiment.executions SET status='failed',status_reason='Executor parou.' WHERE id=$1",[execution.id]);
  assert.equal((await call(`/executions/${execution.id}/cancel`,'POST')).status,200);
  const cancelled=(await pool.query('SELECT status,status_reason FROM experiment.executions WHERE id=$1',[execution.id])).rows[0];
  assert.deepEqual([cancelled.status,cancelled.status_reason],['cancelled','Cancelada pelo pesquisador depois da falha: Executor parou.']);
  const redone=await json(`/executions/${execution.id}/redo`,'POST');
  assert.deepEqual([redone.repetition,redone.configuration,redone.settings_sha256,redone.replaces_execution_id],[execution.repetition,execution.configuration,execution.settings_sha256,execution.id]);
  assert.equal((await call(`/executions/${execution.id}/redo`,'POST')).status,409);
  const listed=await json('/executions'),original=listed.find(item=>item.id===execution.id);
  assert.equal(original.replaced_by,redone.id);assert.equal(listed.find(item=>item.id===redone.id).status,'pending');
}));
