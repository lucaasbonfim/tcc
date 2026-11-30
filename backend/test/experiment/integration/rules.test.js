import test from 'node:test';
import assert from 'node:assert/strict';
import {databaseUrl,segmentsFile,withExperiment} from '../../../test-support/experiment-database.js';
import {createSegmentSetService} from '../../../src/experiment/inputs/segment-sets.js';

const options={skip:!databaseUrl};
const rules=(...regras)=>({versao_formato:'1',regras:regras.map(([id_regra,segmentos])=>({id_regra,enunciado:`Enunciado de ${id_regra}.`,segmentos}))});

test('importa as regras e substitui as anteriores do rascunho',options,()=>withExperiment(async({pool,store,project,document})=>{
  const service=createSegmentSetService({pool,store});
  const set=await service.import(project.id,document.id,segmentsFile(document,['Registrar usuários.','O sistema deve permitir o registro.']));
  assert.deepEqual(set.rules,[]);
  const first=await service.importRules(project.id,set.id,rules(['PROJ-R01',['PROJ-S001']],['PROJ-R02',['PROJ-S001','PROJ-S002']]));
  assert.deepEqual(first.rules.map(rule=>[rule.code,rule.segments]),[['PROJ-R01',['PROJ-S001']],['PROJ-R02',['PROJ-S001','PROJ-S002']]]);
  const second=await service.importRules(project.id,set.id,rules(['PROJ-R09',['PROJ-S002']]));
  assert.deepEqual(second.rules.map(rule=>rule.code),['PROJ-R09']);
  await assert.rejects(service.importRules(project.id,set.id,rules(['PROJ-R01',['PROJ-S777']])),/inexistente/);
  assert.deepEqual((await service.detail(project.id,set.id)).rules.map(rule=>rule.code),['PROJ-R09']);
}));
