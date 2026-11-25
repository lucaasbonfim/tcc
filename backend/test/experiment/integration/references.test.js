import test from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import {createExecutionFixture,databaseUrl,withExperiment} from '../../../test-support/experiment-database.js';
import {createReferenceService} from '../../../src/experiment/judgement/references.js';

const options={skip:!databaseUrl};
const fill=async(buffer,lines)=>{
  const workbook=new ExcelJS.Workbook();await workbook.xlsx.load(buffer);
  const sheet=workbook.getWorksheet('Julgamento'),headers=sheet.getRow(5).values;
  for(const [row,values] of Object.entries(lines))for(const [header,value] of Object.entries(values))sheet.getCell(Number(row),headers.indexOf(header)).value=value;
  return Buffer.from(await workbook.xlsx.writeBuffer());
};
const problem={'Usar esta linha?':'Sim','Tipo de problema':'omissao','Segmentos':'PROJ-S001','Trechos':'x','Justificativa':'x'};
const withReference=action=>withExperiment(async context=>{
  const execution=await createExecutionFixture(context),{pool}=context,service=createReferenceService({pool}),project=context.project.id;
  const set=(status,started=true)=>pool.query('UPDATE experiment.executions SET status=$2,started_at=$3 WHERE id=$1',[execution.id,status,started ? new Date() : null]);
  await set('pending',false);
  const template=kind=>service.template(project,kind,execution.segment_set_id),close=(kind,file)=>service.commit(project,kind,execution.segment_set_id,file),load=(kind,file)=>service.import(project,kind,execution.segment_set_id,file);
  return action({service,project,set,template,close,load,pool,execution});
});

test('fecha só pelo hash antes das execuções e importa o mesmo arquivo depois',options,()=>withReference(async({service,project,set,template,close,load,pool})=>{
  const file=await fill(await template('requirements'),{6:problem,8:{...problem,'Tipo de problema':'ambiguidade'}});
  const {sha256}=await close('requirements',file);
  assert.match(sha256,/^[a-f0-9]{64}$/);assert.deepEqual(await service.items(project,'requirements'),[]);
  assert.deepEqual((await service.status(project)).map(row=>[row.kind,row.items]),[['requirements',0]]);
  await assert.rejects(load('requirements',file),/depois de encerradas/);
  await set('running');await assert.rejects(load('requirements',file),/depois de encerradas/);
  await set('completed');
  await assert.rejects(load('requirements',Buffer.concat([file,Buffer.from(' ')])),/não é o que foi fechado/);
  assert.deepEqual(await load('requirements',file),{kind:'requirements',items:2});
  assert.deepEqual((await service.items(project,'requirements')).map(item=>[item.code,item.content.tipo_problema,item.content.segmentos]),[['P01','omissao',['PROJ-S001']],['P03','ambiguidade',['PROJ-S001']]]);
  await assert.rejects(load('requirements',file),/já foi importado/);
  await assert.rejects(pool.query('DELETE FROM experiment.reference_items'),/preservado/);
}));

test('não fecha depois da primeira execução nem duas vezes',options,()=>withReference(async({set,template,close})=>{
  const file=await fill(await template('requirements'),{6:problem});
  await close('requirements',file);await assert.rejects(close('requirements',file),/já foi fechado/);
  await set('completed');const other=await fill(await template('divergences'),{6:{'Usar esta linha?':'Sim','Origem':'original','Regra':'PROJ-R01','Segmentos':'PROJ-S001','Comportamento esperado':'e','Comportamento observado':'o','Evidências':'v'}});
  await assert.rejects(close('divergences',other),/antes da primeira execução/);
  await assert.rejects(close('outro',file),/desconhecido/);
}));

test('erros aparecem ao fechar, quando ainda podem ser corrigidos, e nada é gravado',options,()=>withReference(async({service,project,template,close})=>{
  const line={'Usar esta linha?':'Sim','Origem':'defeito_inserido','Regra':'PROJ-R01','Segmentos':'PROJ-S001, PROJ-S999','Comportamento esperado':'e','Comportamento observado':'o','Evidências':'v'};
  const file=await fill(await template('divergences'),{6:line,7:{'Origem':'original'},8:{...line,'Regra':'PROJ-R77'}});
  await assert.rejects(close('divergences',file),error=>/Linha 6 \(V01\): segmento inexistente: PROJ-S999/.test(error.message) && /defeito inserido exige/.test(error.message)
    && /Linha 7 \(V02\): linha preenchida sem marcar/.test(error.message) && /"PROJ-R77" não é uma opção/.test(error.message));
  await assert.rejects(close('divergences',await template('divergences')),/Gabarito vazio/);
  assert.deepEqual(await service.status(project),[]);
}));
