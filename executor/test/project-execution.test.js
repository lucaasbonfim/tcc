import test from 'node:test';
import assert from 'node:assert/strict';
import {sha256} from '../../shared/execution-protocol.js';
import {executeProjectTest,PROJECT_LIMITS,validateProjectRequest} from '../src/project-execution.js';

const code='class RegraTest {}';
const request={protocol_version:2,job_id:'3f2b8c1e-6f2a-4c0d-9a53-0d5f2f1b7a10',image_id:`sha256:${'d'.repeat(64)}`,
  test:{class_name:'app.RegraTest',code,sha256:sha256(code)}};
const report=extra=>JSON.stringify({protocol_version:2,job_id:request.job_id,status:'executed',isolation:{non_root:true},
  tests:[{test_name:'regra()',status:'passed',observed:'ok'}],...extra});

function fakeDocker(start) {
  const calls=[];
  return {calls,runDocker:async(args,options)=>{
    calls.push({args,options});
    if(args[0]==='start')return {code:0,terminated:false,stdout:'',stderr:'',...start};
    return {code:0,terminated:false,stdout:'',stderr:''};
  }};
}

test('executa um teste em contêiner próprio e o remove ao final',async()=>{
  const {runDocker,calls}=fakeDocker({stdout:report()});
  const result=await executeProjectTest(request,{runDocker});
  assert.deepEqual(calls.map(call=>call.args[0]),['create','start','rm']);
  assert.ok(calls[0].args.includes('/opt/research/run-project.mjs'));assert.ok(!calls[0].args.includes('-v'));
  assert.ok(calls[0].args.includes('nofile=1024:1024'));
  assert.equal(JSON.parse(calls[1].options.input).test.code,code);
  assert.equal(result.status,'executed');assert.deepEqual(result.limits,PROJECT_LIMITS);assert.equal(result.test_sha256,request.test.sha256);
});

test('interrupções não viram resultado e sempre removem o contêiner',async()=>{
  const cases=[[{terminated:true,code:null},'timeout'],[{terminated:true,overflow:true,code:null},'resource_limit'],[{code:137},'resource_limit'],[{code:1,stderr:'x'},'infrastructure_error'],[{stdout:'não é json'},'infrastructure_error']];
  for(const [outcome,status] of cases) {
    const {runDocker,calls}=fakeDocker(outcome),result=await executeProjectTest(request,{runDocker});
    assert.equal(result.status,status);assert.deepEqual(result.tests,[]);assert.equal(calls.at(-1).args[0],'rm');
  }
});

test('recusa relatório sem isolamento confirmado ou de outro trabalho',async()=>{
  for(const stdout of [report({isolation:{network_none:false}}),report({isolation:{}}),report({job_id:'outro'}),report({tests:[{status:'aprovado'}]})]) {
    const {runDocker}=fakeDocker({stdout});
    assert.equal((await executeProjectTest(request,{runDocker})).status,'infrastructure_error');
  }
});

test('falha de limpeza interrompe o executor',async()=>{
  const runDocker=async args=>({code:args[0]==='rm' ? 1 : 0,terminated:false,stdout:report(),stderr:''});
  await assert.rejects(executeProjectTest(request,{runDocker}),/cleanup/);
});

test('valida imagem, nome da classe, hash e limites',()=>{
  assert.throws(()=>validateProjectRequest({...request,image_id:'tcc-project:latest'}),/image/);
  assert.equal(validateProjectRequest({...request,test:{...request.test,class_name:'com.exemplo.LojaVirtual.service.RegraTest'}}).test.class_name,'com.exemplo.LojaVirtual.service.RegraTest');
  for(const class_name of ['../x','app.regra','app/Regra','A;B',''])assert.throws(()=>validateProjectRequest({...request,test:{...request.test,class_name}}),/class name/);
  assert.throws(()=>validateProjectRequest({...request,test:{...request.test,code:`${code} `}}),/hash/);
  assert.throws(()=>validateProjectRequest({...request,limits:{memory:1}}),/range/);
  assert.equal(validateProjectRequest({...request,limits:{memory:536870912}}).limits.memory,536870912);
});
