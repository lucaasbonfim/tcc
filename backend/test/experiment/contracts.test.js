import test from 'node:test';
import assert from 'node:assert/strict';
import * as contracts from '../../src/experiment/agents/contracts.js';

const segments=['PROJ-S001','PROJ-S002'],cases=['PROJ-R01-C01'];
const has=(problems,pattern)=>assert.ok(problems.some(problem=>pattern.test(problem)),`${pattern} em ${JSON.stringify(problems)}`);

test('análise e casos só citam segmentos e regras existentes, e cobrem todas as regras',()=>{
  const analysis=contracts.validateAnalysis(segments);
  assert.deepEqual(analysis({apontamentos:[{segmentos:['PROJ-S001']}],duvidas:[{segmentos:[],duvida:'x'}]}),[]);
  has(analysis({apontamentos:[{segmentos:['PROJ-S009']}],duvidas:[]}),/apontamentos\[0\].*PROJ-S009/);
  has(analysis({apontamentos:[{segmentos:['PROJ-S001','PROJ-S001']}],duvidas:[]}),/repetido/);
  const validate=contracts.validateCases({segmentIds:segments,ruleIds:['PROJ-R01','PROJ-R02']});
  has(validate({casos:[{id_regra:'PROJ-R01',segmentos:['PROJ-S001']}],duvidas:[]}),/regra sem caso de teste: PROJ-R02/);
  has(validate({casos:[{id_regra:'PROJ-R77',segmentos:['PROJ-S001']}],duvidas:[]}),/regra inexistente/);
});

test('teste unitário segue o nome do caso e não carrega o Spring',()=>{
  const validate=contracts.validateTests(cases),name=contracts.testClassName(cases[0]);
  assert.equal(name,'PROJ_R01_C01_Test');
  const item=extra=>({testes:[{codigo_caso:cases[0],pacote:null,codigo:`class ${name} { @Test void a() {} }`,impedimento:null,...extra}]});
  assert.deepEqual(validate(item()),[]);
  assert.deepEqual(validate(item({pacote:'app.regra',codigo:`package app.regra;\nclass ${name} { @ParameterizedTest void a() {} }`})),[]);
  assert.deepEqual(validate(item({codigo:null,impedimento:'A regra não está em método acessível.'})),[]);
  has(validate(item({impedimento:'x'})),/e não os dois/);has(validate(item({codigo:null})),/e não os dois/);
  has(validate(item({codigo:'class Outra { @Test void a() {} }'})),/deve se chamar/);
  has(validate(item({codigo:`class ${name} {}`})),/método de teste/);
  has(validate(item({codigo:`@SpringBootTest class ${name} { @Test void a() {} }`})),/Spring/);
  assert.deepEqual(validate(item({pacote:'com.exemplo.LojaVirtual.service',codigo:`package com.exemplo.LojaVirtual.service;
class ${name} { @Test void a() {} }`})),[]);
  has(validate(item({pacote:'app'})),/pacote informado/);has(validate(item({pacote:'app..regra'})),/pacote inválido/);
  has(validate({testes:[]}),/sem resposta/);has(validate(item({codigo_caso:'PROJ-R09-C01'})),/inexistente/);
  has(validate({testes:[...item().testes,...item().testes]}),/repetido/);
});

test('revisão devolve somente com problemas',()=>{
  const validate=contracts.validateReview(cases),item=(decisao,problemas)=>({revisoes:[{codigo_caso:cases[0],decisao,problemas}]});
  assert.deepEqual(validate(item('liberado',[])),[]);assert.deepEqual(validate(item('devolvido',[{}])),[]);
  has(validate(item('devolvido',[])),/precisa de problemas/);has(validate(item('liberado',[{}])),/não pode ter/);
});

test('avaliação devolve somente erro do teste, com as evidências do motivo',()=>{
  const validate=contracts.validateEvaluation({caseCodes:cases,segmentIds:segments});
  const item=extra=>({avaliacoes:[{codigo_caso:cases[0],classificacao:'conforme',segmento:'PROJ-S001',trecho_requisito:'x',registro:'execucao',trecho_log:'x',elementos_ausentes:[],devolucao:null,...extra}]});
  const evidence=types=>types.map(tipo=>({tipo,texto:'x'}));
  assert.deepEqual(validate(item()),[]);
  assert.deepEqual(validate(item({classificacao:'erro_do_teste',devolucao:{motivo:'D1',evidencias:evidence(['mensagem_do_compilador','trecho_do_teste'])}})),[]);
  has(validate(item({classificacao:'divergencia',devolucao:{motivo:'D4',evidencias:evidence(['regra_do_caso','trecho_da_verificacao','resultado_da_execucao'])}})),/somente para erro_do_teste/);
  has(validate(item({classificacao:'erro_do_teste'})),/somente para erro_do_teste/);
  has(validate(item({classificacao:'erro_do_teste',devolucao:{motivo:'D4',evidencias:evidence(['regra_do_caso'])}})),/D4 exige a evidência trecho_da_verificacao/);
  has(validate(item({trecho_log:null})),/elementos_ausentes.*trecho_log/);
  assert.deepEqual(validate(item({classificacao:'inconclusivo',trecho_log:null,elementos_ausentes:['log da execução']})),[]);
  has(validate(item({segmento:'PROJ-S009'})),/inexistente/);
});

test('resposta à devolução exige caso e fundamento somente ao corrigir',()=>{
  const validate=contracts.validateReturn({caseCodes:cases,segmentIds:segments});
  const item=extra=>({respostas:[{codigo_caso:cases[0],acao:'manter_caso',orientacao:'Ajuste a verificação.',caso:null,fundamento:null,...extra}]});
  assert.deepEqual(validate(item()),[]);assert.deepEqual(validate(item({acao:'nao_resolvido',orientacao:null})),[]);
  assert.deepEqual(validate(item({acao:'corrigir_caso',orientacao:null,caso:{segmentos:['PROJ-S001']},fundamento:{segmento:'PROJ-S002',trecho:'x'}})),[]);
  has(validate(item({orientacao:null})),/orientação/);has(validate(item({acao:'corrigir_caso'})),/obrigatórios/);
  has(validate(item({caso:{segmentos:['PROJ-S001']},fundamento:{segmento:'PROJ-S001',trecho:'x'}})),/obrigatórios/);
  has(validate(item({acao:'corrigir_caso',caso:{segmentos:['PROJ-S009']},fundamento:{segmento:'PROJ-S008',trecho:'x'}})),/PROJ-S008/);
});

test('esquemas recusam campos extras e listam todos os campos como obrigatórios',()=>{
  const visit=schema=>{
    if(schema.type==='object'){assert.equal(schema.additionalProperties,false);assert.deepEqual(schema.required,Object.keys(schema.properties));Object.values(schema.properties).forEach(visit);}
    if(schema.items)visit(schema.items);if(schema.anyOf)schema.anyOf.forEach(visit);
  };
  for(const [name,schema] of Object.entries(contracts))if(name.endsWith('_SCHEMA'))visit(schema);
});
