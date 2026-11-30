import test from 'node:test';
import assert from 'node:assert/strict';
import {databaseUrl,segmentsFile,withExperiment} from '../../../test-support/experiment-database.js';
import {createSegmentSetService} from '../../../src/experiment/inputs/segment-sets.js';

const options={skip:!databaseUrl};

test('importa versões do conjunto e guarda o texto sem alterações',options,()=>withExperiment(async({pool,store,project,document})=>{
  const service=createSegmentSetService({pool,store}),content=segmentsFile(document,['O sistema deve permitir o registro.']);
  const first=await service.import(project.id,document.id,content),second=await service.import(project.id,document.id,content);
  assert.deepEqual([first.version,second.version],[1,2]);
  assert.equal(first.segments[0].literal_text,'O sistema deve permitir o registro.');assert.equal(first.segments[0].text_check,'found');
  assert.deepEqual(await store.json(first.source),content);
  const list=await service.list(project.id);
  assert.deepEqual(list.map(item=>[item.version,item.segment_count,item.pending_confirmations]),[[2,1,0],[1,1,0]]);
}));

test('texto não localizado exige confirmação justificada',options,()=>withExperiment(async({pool,store,project,document})=>{
  const service=createSegmentSetService({pool,store});
  const set=await service.import(project.id,document.id,segmentsFile(document,['O sistema deve permitir o registro.','Texto ausente do documento.']));
  assert.equal(set.pending_confirmations,1);
  await assert.rejects(service.confirm(project.id,set.id,'PROJ-S002',{justification:' '}),/Justificativa/);
  await assert.rejects(service.confirm(project.id,set.id,'PROJ-S001',{justification:'x'}),/não exige/);
  const confirmed=await service.confirm(project.id,set.id,'PROJ-S002',{justification:'Conferido no PDF: texto em caixa de diagrama.'});
  assert.equal(confirmed.pending_confirmations,0);
}));

test('arquivo recusado não cria conjunto',options,()=>withExperiment(async({pool,store,project,document})=>{
  const service=createSegmentSetService({pool,store});
  await assert.rejects(service.import(project.id,document.id,{...segmentsFile(document,['x']),documento_sha256:'f'.repeat(64)}),/não corresponde/);
  await assert.rejects(service.import(project.id,project.id,segmentsFile(document,['x'])),/Documento não encontrado/);
  assert.deepEqual(await service.list(project.id),[]);
}));
