import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdir,mkdtemp,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createExecutionFixture,databaseUrl,withExperiment} from '../../../test-support/experiment-database.js';
import {createRetrievalIndexes,projectUnits} from '../../../src/experiment/retrieval/indexes.js';
import {createSearch} from '../../../src/experiment/retrieval/search.js';

const options={skip:!databaseUrl},VOCABULARY=['curso','aluno','multa','registro'];
// Representação sintética: presença de poucas palavras. Só para verificar o mecanismo.
function fakeEmbeddings() {
  let digest='digest-1';
  return {change:()=>{digest='digest-2';},identity:async()=>({model:'sintetico',digest,ollama_version:'0'}),
    embed:async texts=>texts.map(text=>[...VOCABULARY.map(word=>text.toLowerCase().includes(word) ? 1 : 0),0.01])};
}
async function withSource(_project,action) {
  const directory=await mkdtemp(join(tmpdir(),'tcc-units-'));
  try {
    await mkdir(join(directory,'src/main/java/app'),{recursive:true});await mkdir(join(directory,'src/test/java/app'),{recursive:true});
    await writeFile(join(directory,'src/main/java/app/CursoService.java'),'package app; class CursoService { void buscarCurso() {} }');
    await writeFile(join(directory,'src/main/java/app/MultaService.java'),'package app; class MultaService { int calcularMulta() { return 2; } }');
    await writeFile(join(directory,'src/test/java/app/MultaServiceTest.java'),'package app; class MultaServiceTest { void respostaPronta() {} }');
    return await action(directory);
  }finally{await rm(directory,{recursive:true,force:true});}
}

test('indexa requisitos congelados e código, sem os testes do projeto',options,()=>withExperiment(async context=>{
  const execution=await createExecutionFixture(context),embeddings=fakeEmbeddings();
  const indexes=createRetrievalIndexes({pool:context.pool,embeddings,withSource}),search=createSearch({pool:context.pool,embeddings});
  const code=await indexes.code(execution.code_version_id);
  assert.equal((await indexes.code(execution.code_version_id)).id,code.id);
  const keys=(await context.pool.query('SELECT key FROM experiment.retrieval_units WHERE index_id=$1 ORDER BY key',[code.id])).rows.map(row=>row.key);
  assert.deepEqual(keys,['src/main/java/app/CursoService.java#CursoService','src/main/java/app/MultaService.java#MultaService']);
  const requirements=await indexes.requirements(execution.segment_set_id);
  assert.equal(requirements.unit_count,1);

  const ask=()=>search({executionId:execution.id,indexId:code.id,task:'teste_unitario',query:'O valor da multa por atraso é de 2 reais.',limit:1});
  const first=await ask(),second=await ask();
  assert.equal(first.units[0].symbol,'MultaService');assert.deepEqual(first.units,second.units);
  const saved=(await context.pool.query('SELECT * FROM experiment.retrievals WHERE id=$1',[first.retrieval_id])).rows[0];
  assert.equal(saved.query,'O valor da multa por atraso é de 2 reais.');assert.equal(saved.results[0].key,first.units[0].key);assert.equal(saved.parameters.limit,1);

  const byId=await search({executionId:execution.id,indexId:requirements.id,task:'revisao',query:'PROJ-S001',limit:3});
  assert.equal(byId.units[0].key,'PROJ-S001');
  embeddings.change();await assert.rejects(ask(),/mudou/);
}));

test('identificador no código é localizado pela busca textual',options,()=>withExperiment(async context=>{
  const execution=await createExecutionFixture(context),embeddings={...fakeEmbeddings(),embed:async texts=>texts.map(()=>[1,1])};
  const indexes=createRetrievalIndexes({pool:context.pool,embeddings,withSource}),search=createSearch({pool:context.pool,embeddings});
  const code=await indexes.code(execution.code_version_id);
  const found=await search({executionId:execution.id,indexId:code.id,task:'teste',query:"calcular multa d'água | & ! ( :*",limit:1});
  assert.equal(found.units[0].symbol,'MultaService');
  const accented=await search({executionId:execution.id,indexId:code.id,task:'teste',query:'O cálculo das múltas de um aluno',limit:1});
  assert.equal(accented.units[0].symbol,'MultaService');
}));

test('rascunho não é indexado e consulta inválida é recusada',options,()=>withExperiment(async context=>{
  const execution=await createExecutionFixture(context),embeddings=fakeEmbeddings(),indexes=createRetrievalIndexes({pool:context.pool,embeddings,withSource});
  const {createSegmentSetService}=await import('../../../src/experiment/inputs/segment-sets.js');
  const {segmentsFile}=await import('../../../test-support/experiment-database.js');
  const draft=await createSegmentSetService(context).import(context.project.id,context.document.id,segmentsFile(context.document,['O sistema deve permitir o registro.']));
  await assert.rejects(indexes.requirements(draft.id),/congelado/);
  const search=createSearch({pool:context.pool,embeddings}),index=await indexes.requirements(execution.segment_set_id);
  for(const extra of [{limit:0},{query:' '}])await assert.rejects(search({executionId:execution.id,indexId:index.id,task:'x',query:'registro',limit:2,...extra}),/inválida|vazia/);
}));

test('unidades seguem a ordem do caminho e exigem código principal',async()=>{
  await withSource(null,async directory=>assert.equal((await projectUnits(directory)).length,2));
  const empty=await mkdtemp(join(tmpdir(),'tcc-empty-'));
  try{await mkdir(join(empty,'src/main/java'),{recursive:true});await assert.rejects(projectUnits(empty),/sem código/);}finally{await rm(empty,{recursive:true,force:true});}
});
