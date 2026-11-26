import test from 'node:test';
import assert from 'node:assert/strict';
import {createExecutionFixture,databaseUrl,withExperiment} from '../../../test-support/experiment-database.js';
import {createExecutionSettings,orderFor} from '../../../src/experiment/execution/settings.js';

const options={skip:!databaseUrl};
export const environmentOf=(overrides={})=>async()=>({claudeCodeVersion:'2.1.330',application:{commit:'c'.repeat(40),modified:false},embedding:{model:'sintetico',digest:'digest-1'},...overrides});
const input=(execution,extra={})=>({code_version_id:execution.code_version_id,segment_set_id:execution.segment_set_id,repetitions:2,effort:'medium',
  review_rounds:2,correction_cycles:3,retrieved_segments:5,retrieved_code_units:5,...extra});

test('cria as repetições das duas configurações com a mesma configuração congelada',options,()=>withExperiment(async context=>{
  const fixture=await createExecutionFixture(context),settings=createExecutionSettings({pool:context.pool,environment:environmentOf()});
  const created=await settings.create(input(fixture));
  assert.deepEqual(created.map(row=>[row.repetition,row.configuration]),[[1,'centralized'],[1,'multi_agent'],[2,'multi_agent'],[2,'centralized']]);
  assert.equal(new Set(created.map(row=>row.settings_sha256)).size,1);
  // A fila segue a ordem de criação, que alterna a configuração que começa cada repetição.
  const positions=created.map(row=>Number(row.queue_position));assert.deepEqual(positions,[...positions].sort((a,b)=>a-b));
  assert.equal(created[0].settings.model,'claude-sonnet-5-5');assert.ok(created[0].settings.instructions.central && created[0].settings.schemas.CASES_SCHEMA);
  assert.equal(created[0].settings.application.commit,'c'.repeat(40));assert.match(created[0].settings.instruction_files['tarefa-casos.md'],/^[a-f0-9]{64}$/);
  await settings.verify(created[0]);
  // Pedir mais repetições continua a numeração; o banco recusa um número repetido.
  assert.deepEqual((await settings.create(input(fixture,{repetitions:1,configurations:['multi_agent']}))).map(row=>row.repetition),[3]);
  const [first]=created,copy=['project_id','code_version_id','segment_set_id','configuration','repetition','settings','settings_sha256'];
  const duplicate=()=>context.pool.query(`INSERT INTO experiment.executions(id,${copy.join(',')}) SELECT gen_random_uuid(),${copy.join(',')} FROM experiment.executions WHERE id=$1`,[first.id]);
  await assert.rejects(duplicate(),error=>error.code==='23505');
  await context.pool.query("UPDATE experiment.executions SET status='invalidated' WHERE id=$1",[first.id]);
  await duplicate();
  await assert.rejects(createExecutionSettings({pool:context.pool,environment:environmentOf({application:null})}).create(input(fixture)),/Commit da aplicação/);
}));

test('a configuração que começa alterna entre projetos e entre repetições',()=>{
  const both=['centralized','multi_agent'],first=(repetition,project)=>orderFor(both,repetition,project)[0];
  assert.deepEqual([first(1,0),first(1,1),first(1,2),first(1,3)],['centralized','multi_agent','centralized','multi_agent']);
  assert.deepEqual([first(1,1),first(2,1)],['multi_agent','centralized']);
  assert.deepEqual(orderFor(['multi_agent'],2,0),['multi_agent']);
});

test('ambiente diferente do congelado impede o início',options,()=>withExperiment(async context=>{
  const fixture=await createExecutionFixture(context),[execution]=await createExecutionSettings({pool:context.pool,environment:environmentOf()}).create(input(fixture));
  const verify=overrides=>createExecutionSettings({pool:context.pool,environment:environmentOf(overrides)}).verify(execution);
  await assert.rejects(verify({claudeCodeVersion:'2.1.331'}),/Versão do Claude Code mudou/);
  await assert.rejects(verify({embedding:{model:'x',digest:'digest-2'}}),/embeddings/);
  const settings=createExecutionSettings({pool:context.pool,environment:environmentOf()});
  await assert.rejects(settings.verify({...execution,settings:{...execution.settings,instructions:{}}}),/Instruções/);
  await assert.rejects(settings.verify({...execution,settings:{...execution.settings,review_rounds:9}}),/adulterada/);
}));

test('recusa rascunho, versão de outro projeto e valores inválidos',options,()=>withExperiment(async context=>{
  const fixture=await createExecutionFixture(context),settings=createExecutionSettings({pool:context.pool,environment:environmentOf()});
  for(const extra of [{effort:'ultra'},{review_rounds:-1},{repetitions:0},{configurations:['sem_revisor']},{retrieved_segments:0}])
    await assert.rejects(settings.create(input(fixture,extra)),error=>error.statusCode===422);
  await assert.rejects(settings.create(input(fixture,{code_version_id:fixture.project_id})),/não pertence/);
  const {createSegmentSetService}=await import('../../../src/experiment/inputs/segment-sets.js'),{segmentsFile}=await import('../../../test-support/experiment-database.js');
  const draft=await createSegmentSetService(context).import(context.project.id,context.document.id,segmentsFile(context.document,['O sistema deve permitir o registro.']));
  await assert.rejects(settings.create(input(fixture,{segment_set_id:draft.id})),/Congele/);
}));
