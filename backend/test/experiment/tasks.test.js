import test from 'node:test';
import assert from 'node:assert/strict';
import {createAgentTasks} from '../../src/experiment/agents/tasks.js';

const segments=[{internal_id:'PROJ-S001',original_id:'RF001',kind:'RF',pages:[1],transcribed:false,literal_text:'A multa é de 2 reais por dia.'}];
const rules=[{code:'PROJ-R01',statement:'ENUNCIADO',segments:['PROJ-S001']}];
const cases=[{code:'PROJ-R01-C01',rule_code:'PROJ-R01',content:{titulo:'t',objetivo:'o',segmentos:['PROJ-S001'],pre_condicoes:[],dados_entrada:[],passos:['x'],resultado_esperado:'r',
  tipo_cenario:'positivo',tecnica:'TECNICA',tecnica_justificativa:'PORQUE',automatizavel:true,automatizacao_justificativa:'AUTO'}}];
const tests=[{case_code:'PROJ-R01-C01',code:'class PROJ_R01_C01_Test { // COMENTARIO\n @Test void a() {} }'}];
const code=[{path:'src/main/java/app/MultaService.java',symbol:'MultaService',kind:'class',content:'class MultaService {}'}];
const executions=[{case_code:'PROJ-R01-C01',result:{status:'executed',compilation:{exit_code:0,stdout:'',stderr:''},execution:{exit_code:0,timed_out:false,stderr:''},tests:[],stdout:'',stderr:''}}];

function recorder() {
  const made=[];
  return {made,tasks:createAgentTasks({calls:{call:async(session,request,options)=>{made.push({session,...request,validate:options.validate,signal:options.signal});return {outcome:'valid'};}}})};
}
const seen=request=>request.files.map(file=>`${file.path}\n${file.content}`).join('\n');
const paths=request=>request.files.map(file=>file.path);

test('análise, casos e devolução não recebem código; os demais recebem',async()=>{
  const {tasks,made}=recorder();
  await tasks.analyze('s',{segments});await tasks.elaborate('s',{segments,rules});await tasks.answerReturns('s',{cases,requests:[{codigo_caso:cases[0].code}],segments});
  for(const request of made)assert.doesNotMatch(seen(request),/MultaService/,request.task);
  assert.deepEqual(made.map(request=>request.task),['analise','casos','devolucao']);
  assert.doesNotMatch(seen(made[1]),/ENUNCIADO/);assert.deepEqual(paths(made[1]),['regras.json','segmentos.md']);
  await tasks.buildTests('s',{cases,segments,code});await tasks.fixTests('s',{cases,tests,requests:[{}],segments,code});await tasks.review('s',{cases,tests,segments,code});
  for(const request of made.slice(3))assert.match(seen(request),/class MultaService/,request.task);
  assert.ok(!paths(made[3]).includes('pedidos.json') && paths(made[4]).includes('pedidos.json'));
});

test('avaliador não recebe técnica, justificativas nem comentários, e recebe os registros',async()=>{
  const {tasks,made}=recorder();
  await tasks.evaluate('s',{cases,tests,executions,segments,code});
  const content=seen(made[0]);
  assert.doesNotMatch(content,/TECNICA|PORQUE|AUTO|COMENTARIO|ENUNCIADO/);
  for(const part of ['registros/PROJ_R01_C01_Test.json','testes/PROJ_R01_C01_Test.java','requisitos.md','casos.json'])assert.ok(paths(made[0]).includes(part),part);
});

test('arquivo essencial não lido impede a aceitação da saída; os demais são opcionais',async()=>{
  const {tasks,made}=recorder();
  await tasks.analyze('s',{segments});
  const output={apontamentos:[],duvidas:[]};
  assert.deepEqual(made[0].validate(output,{tool_uses:[]}),['arquivo da tarefa não lido: segmentos.md']);
  assert.deepEqual(made[0].validate(output,{tool_uses:[{tool:'Read',failed:false,input:{file_path:'C:/w/segmentos.md'}}]}),[]);
  const use=file_path=>({tool:'Read',failed:false,input:{file_path}}),built={testes:[{codigo_caso:cases[0].code,pacote:null,codigo:tests[0].code,impedimento:null}]};
  await tasks.buildTests('s',{cases,segments,code});
  assert.deepEqual(made[1].validate(built,{tool_uses:[use('casos.json')]}),[]);
  assert.deepEqual(made[1].validate(built,{tool_uses:[use('requisitos.md')]}),['arquivo da tarefa não lido: casos.json']);
  // O agente central já leu os requisitos e escreveu os testes na mesma sessão: nada disso pode ser exigido de novo.
  await tasks.review('s',{cases,tests,segments,code});
  assert.deepEqual(made[2].validate({revisoes:[{codigo_caso:cases[0].code,decisao:'liberado',problemas:[]}]},{tool_uses:[]}),[]);
});

test('a mensagem lista a tarefa e os arquivos e usa o esquema correspondente',async()=>{
  const {tasks,made}=recorder(),controller=new AbortController();
  await tasks.review('sessao',{cases,tests,segments,code},{signal:controller.signal});
  assert.equal(made[0].session,'sessao');assert.equal(made[0].signal,controller.signal);
  assert.match(made[0].prompt,/^Tarefa: revisao\n\nArquivos:\n- casos\.json/);assert.ok('revisoes' in made[0].schema.properties);
  assert.ok(made[0].maxTurns>0 && made[0].timeoutMs>0);
});
