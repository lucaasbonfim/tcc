import test from 'node:test';
import assert from 'node:assert/strict';
import {sha256} from '../../../shared/execution-protocol.js';
import {createProjectExecutorClient} from '../../src/experiment/execution/executor-client.js';

const config={url:'http://127.0.0.1:8091',token:'x'.repeat(32),mode:'docker-desktop-dev'};
const imageId=`sha256:${'e'.repeat(64)}`,commitSha='a'.repeat(40),project={repositoryUrl:'https://github.com/example/repo',commitSha};
const run={jobId:'3f2b8c1e-6f2a-4c0d-9a53-0d5f2f1b7a10',imageId,className:'RegraTest',code:'class RegraTest {}'};

function client(responses,options={}) {
  const calls=[];
  const fetchImpl=async(url,request)=>{
    calls.push({path:url.pathname,method:request.method,body:request.body && JSON.parse(request.body)});
    const answer=responses[`${request.method} ${url.pathname}`];
    const value=Array.isArray(answer) ? (answer.length>1 ? answer.shift() : answer[0]) : answer;
    return new Response(JSON.stringify(value?.body ?? value ?? {}),{status:value?.code ?? 200});
  };
  return {calls,api:createProjectExecutorClient(config,{fetchImpl,pollMs:1,...options})};
}
const finished=extra=>({status:'finished',result:{status:'executed',job_id:run.jobId,image_id:imageId,test_sha256:sha256(run.code),tests:[],...extra}});

test('aguarda a imagem do commit e devolve a identidade',async()=>{
  const id='d'.repeat(64),record={commit_sha:commitSha,image:{image_id:imageId}};
  const {api,calls}=client({'POST /v2/images':{id},[`GET /v2/images/${id}`]:[{...record,status:'preparing'},{...record,status:'ready'}]});
  assert.equal((await api.prepareImage(project)).image_id,imageId);
  assert.deepEqual(calls[0].body,{repository_url:project.repositoryUrl,commit_sha:commitSha});
  const failed=client({'POST /v2/images':{id},[`GET /v2/images/${id}`]:{...record,status:'failed',error:'A.java não compila'}});
  await assert.rejects(failed.api.prepareImage(project),/A\.java/);
});

test('executa um teste e confere a correspondência do resultado',async()=>{
  const path=`/v2/tests/${run.jobId}`,ok=client({'POST /v2/tests':{},[`GET ${path}`]:[{status:'running'},finished()]});
  assert.equal((await ok.api.runTest(run)).status,'executed');assert.equal(ok.calls[0].body.test.sha256,sha256(run.code));
  for(const extra of [{image_id:'outra'},{test_sha256:'x'},{job_id:'y'}])
    await assert.rejects(client({'POST /v2/tests':{},[`GET ${path}`]:finished(extra)}).api.runTest(run),/não corresponde/);
  const restarted=client({'POST /v2/tests':{},[`GET ${path}`]:{status:'finished',result:{status:'infrastructure_error',tests:[]}}});
  assert.equal((await restarted.api.runTest(run)).status,'infrastructure_error');
});

test('cancelamento e prazo avisam o executor',async()=>{
  const path=`/v2/tests/${run.jobId}`,responses={'POST /v2/tests':{},[`GET ${path}`]:{status:'running'},[`DELETE ${path}`]:{}};
  const late=client(responses,{testTimeoutMs:15});
  await assert.rejects(late.api.runTest(run),/no prazo/);assert.equal(late.calls.at(-1).method,'DELETE');
  const cancelled=client(responses),controller=new AbortController(),pending=cancelled.api.runTest(run,{signal:controller.signal});
  setTimeout(()=>controller.abort(new Error('cancelado')),10);
  await assert.rejects(pending,/cancelado/);assert.equal(cancelled.calls.at(-1).method,'DELETE');
});

test('recusa transporte inseguro, falta de configuração e erros do executor',async()=>{
  await assert.rejects(createProjectExecutorClient({...config,token:'curto'}).prepareImage(project),/não configurado/);
  await assert.rejects(createProjectExecutorClient({...config,url:'http://example.com'}).prepareImage(project),/HTTPS/);
  await assert.rejects(createProjectExecutorClient({...config,mode:'dedicated-vm'}).prepareImage(project),/HTTPS/);
  await assert.rejects(client({'POST /v2/images':{code:503,body:{error:'Isolation not validated'}}}).api.prepareImage(project),error=>error.statusCode===503 && /Isolation/.test(error.message));
});
