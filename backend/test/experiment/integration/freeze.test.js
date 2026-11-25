import test from 'node:test';
import assert from 'node:assert/strict';
import {databaseUrl,segmentsFile,withExperiment} from '../../../test-support/experiment-database.js';
import {createSegmentSetService} from '../../../src/experiment/inputs/segment-sets.js';

const options={skip:!databaseUrl};
const rules=(enunciado='Regra.')=>({versao_formato:'1',regras:[{id_regra:'PROJ-R01',enunciado,segmentos:['PROJ-S001']}]});
const prepare=async(service,project,document,texts=['O sistema deve permitir o registro.'],ruleFile=rules())=>{
  const set=await service.import(project.id,document.id,segmentsFile(document,texts));
  if(ruleFile)await service.importRules(project.id,set.id,ruleFile);
  return set;
};

test('congela por conteúdo: mesmo conteúdo, mesmo hash; mudança, outro hash',options,()=>withExperiment(async({pool,store,project,document})=>{
  const service=createSegmentSetService({pool,store}),frozen=[];
  for(const ruleFile of [rules(),rules(),rules('Regra alterada.')])
    frozen.push(await service.freeze(project.id,(await prepare(service,project,document,undefined,ruleFile)).id));
  assert.ok(frozen.every(set=>set.status==='frozen' && /^[a-f0-9]{64}$/.test(set.content_sha256)));
  assert.equal(frozen[0].content_sha256,frozen[1].content_sha256);assert.notEqual(frozen[0].content_sha256,frozen[2].content_sha256);
}));

test('não congela sem regras nem com texto pendente de confirmação',options,()=>withExperiment(async({pool,store,project,document})=>{
  const service=createSegmentSetService({pool,store});
  await assert.rejects(service.freeze(project.id,(await prepare(service,project,document,undefined,null)).id),/regras/);
  const pending=await prepare(service,project,document,['Texto ausente.']);
  await assert.rejects(service.freeze(project.id,pending.id),/confirmação/);
  await service.confirm(project.id,pending.id,'PROJ-S001',{justification:'Conferido no PDF.'});
  assert.equal((await service.freeze(project.id,pending.id)).status,'frozen');
}));

test('conjunto congelado recusa alterações pelo serviço e pelo banco',options,()=>withExperiment(async({pool,store,project,document})=>{
  const service=createSegmentSetService({pool,store}),set=await prepare(service,project,document);
  await service.freeze(project.id,set.id);
  await assert.rejects(service.importRules(project.id,set.id,rules()),/congelado/);
  await assert.rejects(service.freeze(project.id,set.id),/congelado/);
  for(const sql of ['UPDATE experiment.segments SET literal_text=literal_text WHERE set_id=$1','DELETE FROM experiment.rule_segments WHERE set_id=$1',
    'UPDATE experiment.rules SET statement=statement WHERE set_id=$1',"UPDATE experiment.segment_sets SET status='draft',frozen_at=NULL,content_sha256=NULL WHERE id=$1",
    'DELETE FROM experiment.segment_sets WHERE id=$1'])await assert.rejects(pool.query(sql,[set.id]),/congelado/);
}));
