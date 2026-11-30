import test from 'node:test';
import assert from 'node:assert/strict';
import * as inputs from '../../src/experiment/agents/inputs.js';

const segment=(number,literal_text='Texto.')=>({internal_id:`PROJ-S${String(number).padStart(3,'0')}`,original_id:null,kind:'Requisito funcional',pages:[1,2],transcribed:false,literal_text});
const testCase={code:'PROJ-R01-C01',rule_code:'PROJ-R01',content:{titulo:'t',objetivo:'o',segmentos:['PROJ-S001'],pre_condicoes:['p'],dados_entrada:['d'],passos:['x'],resultado_esperado:'r',
  tipo_cenario:'positivo',tecnica:'SEGREDO-TECNICA',tecnica_justificativa:'SEGREDO-PORQUE',automatizavel:true,automatizacao_justificativa:'SEGREDO-AUTO'}};

test('quebras não alteram as palavras nem perdem conteúdo',()=>{
  const text=`${'palavra '.repeat(700).trim()}\nlinha curta\n${'x'.repeat(4000)}`,wrapped=inputs.wrapLines(text);
  assert.ok(wrapped.split('\n').every(line=>line.length<=1500));
  assert.equal(wrapped.replace(/\s/g,''),text.replace(/\s/g,''));assert.ok(wrapped.includes('\nlinha curta\n'));
});

test('segmentos trazem atributos e texto literal, e são divididos em arquivos legíveis',()=>{
  const [file]=inputs.segmentFiles([segment(1,'O  sistema\ndeve "permitir".')]);
  assert.equal(file.path,'segmentos.md');
  assert.ok(file.content.includes('## PROJ-S001') && file.content.includes('Identificador original: não informado') && file.content.includes('Páginas: 1, 2') && file.content.includes('O  sistema\ndeve "permitir".'));
  const many=inputs.segmentFiles(Array.from({length:30},(_,i)=>segment(i+1,'linha\n'.repeat(100))));
  assert.ok(many.length>1 && many.every(item=>item.content.split('\n').length<=1300));
  assert.equal(many.map(item=>item.path)[0],'segmentos-01.md');
  assert.equal(many.map(item=>item.content).join('').match(/^## PROJ-S/gm).length,30);
});

test('enunciado do pesquisador não chega aos agentes',()=>{
  const {content}=inputs.ruleFile([{code:'PROJ-R01',statement:'RESPOSTA-PRONTA',segments:['PROJ-S001']}]);
  assert.ok(!content.includes('RESPOSTA-PRONTA'));assert.deepEqual(JSON.parse(content),[{id_regra:'PROJ-R01',segmentos:['PROJ-S001']}]);
});

test('avaliador recebe o caso sem técnica e sem justificativas',()=>{
  const forAgents=inputs.caseFile([testCase]).content,forEvaluator=inputs.caseFile([testCase],{forEvaluator:true}).content;
  assert.ok(forAgents.includes('SEGREDO-TECNICA') && forAgents.includes('PROJ_R01_C01_Test'));
  assert.doesNotMatch(forEvaluator,/SEGREDO|tecnica|automatiz/);
  for(const key of ['pre_condicoes','dados_entrada','passos','resultado_esperado'])assert.ok(key in JSON.parse(forEvaluator)[0],key);
});

test('código, testes e registros viram arquivos com origem identificada',()=>{
  const files=inputs.codeFiles([{path:'src/main/java/app/A.java',symbol:'A.buscar(2)',kind:'method',content:'void buscar() {}'}]);
  assert.equal(files[1].path,'codigo/01-A_buscar_2_.java');assert.equal(JSON.parse(files[0].content)[0].origem,'src/main/java/app/A.java');
  assert.equal(inputs.testFiles([{case_code:'PROJ-R01-C01',code:'class X {}'}])[0].path,'testes/PROJ_R01_C01_Test.java');
  const code='class X { // porque SEGREDO\n  /* SEGREDO */ String url = "http://x"; }';
  assert.ok(inputs.testFiles([{case_code:'C',code}])[0].content.includes('SEGREDO'));
  const reviewed=inputs.testFiles([{case_code:'C',code}],{forEvaluator:true})[0].content;
  assert.ok(!reviewed.includes('SEGREDO') && reviewed.includes('String url = "http://x";'));
  const stderr=Array.from({length:3000},(_,index)=>`linha ${index}`).join('\n');
  const [record,...parts]=inputs.executionFiles([{case_code:'PROJ-R01-C01',result:{status:'executed',compilation:{exit_code:0,stdout:'',stderr},
    execution:{exit_code:0,timed_out:false,stderr:''},tests:[{test_name:'t()',status:'failed',observed:'expected: 1\nwas: 2'}],stdout:'ok',stderr:'',image_id:'IDENTIDADE',isolation:{}}}]);
  const content=JSON.parse(record.content);
  assert.deepEqual(content.execucao.testes[0].observado,['expected: 1','was: 2']);assert.deepEqual(content.compilacao.mensagens,{linhas:3000,arquivos:[1,2,3].map(part=>`registros/PROJ_R01_C01_Test-compilacao-0${part}.log`)});
  assert.deepEqual(parts.map(part=>part.path),content.compilacao.mensagens.arquivos);assert.equal(parts.map(part=>part.content).join(''),`${stderr}\n`);
  assert.equal(parts[0].content.split('\n').length,1201);assert.deepEqual(content.execucao.saida,['ok']);assert.ok(!record.content.includes('IDENTIDADE'));
  assert.equal(JSON.parse(inputs.executionFiles([{case_code:'C',result:{status:'compilation_error',compilation:{exit_code:1,stdout:'',stderr:'erro'},execution:null,tests:[]}}])[0].content).execucao,null);
});

test('arquivos não lidos são identificados',()=>{
  const files=[{path:'segmentos-01.md'},{path:'segmentos-02.md'},{path:'codigo/01-A.java'}],use=(file_path,failed=false)=>({tool:'Read',input:{file_path},failed});
  assert.deepEqual(inputs.unreadFiles(files,[use('C:\\x\\segmentos-01.md'),use('codigo/01-A.java'),use('/tmp/segmentos-02.md',true)]),['segmentos-02.md']);
  assert.match(inputs.taskPrompt('analise',files),/Tarefa: analise\n\nArquivos:\n- segmentos-01\.md/);
});
