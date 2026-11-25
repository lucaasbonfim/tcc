import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import {createExperimentRouter} from '../../src/experiment/http/routes.js';
import {errorHandler} from '../../src/middlewares/errorHandler.js';

const project='3f2b8c1e-6f2a-4c0d-9a53-0d5f2f1b7a10',other='4f2b8c1e-6f2a-4c0d-9a53-0d5f2f1b7a11';

async function withServer(segmentSets,action,options={}) {
  const app=express();
  app.use(express.json({limit:'256kb'}));
  app.use(createExperimentRouter({segmentSets,authorize:(_request,_response,next)=>next(),origin:(_request,_response,next)=>next(),...options}));
  app.use(errorHandler);
  const server=app.listen(0);
  try{return await action(`http://127.0.0.1:${server.address().port}`);}finally{server.close();}
}
const upload=(url,method,body)=>fetch(url,{method,headers:{'Content-Type':'application/octet-stream'},body});

test('importa arquivo maior que o limite geral e devolve o conjunto',()=>{
  const calls=[],segmentSets={import:async(...args)=>{calls.push(args);return {id:other};}};
  return withServer(segmentSets,async base=>{
    const content={texto:'x'.repeat(400000)};
    const response=await upload(`${base}/projects/${project}/documents/${other}/segment-sets`,'POST',JSON.stringify(content));
    assert.equal(response.status,201);assert.deepEqual(await response.json(),{data:{id:other}});assert.deepEqual(calls[0],[project,other,content]);
  });
});

test('recusa JSON inválido, corpo ausente e identificador malformado',()=>withServer({},async base=>{
  const url=`${base}/projects/${project}/segment-sets/${other}/rules`;
  assert.equal((await upload(url,'PUT','{')).status,422);
  assert.equal((await fetch(url,{method:'PUT'})).status,400);
  assert.equal((await fetch(`${base}/projects/abc/segment-sets`)).status,400);
}));

test('erros do serviço mantêm o código e a mensagem',()=>withServer({
  freeze:async()=>{throw Object.assign(new Error('Conjunto congelado não pode ser alterado.'),{statusCode:409});},
},async base=>{
  const response=await fetch(`${base}/projects/${project}/segment-sets/${other}/freeze`,{method:'POST'});
  assert.equal(response.status,409);assert.match(JSON.stringify(await response.json()),/congelado/);
}));

test('sem autorização nada é processado',()=>withServer({list:async()=>assert.fail('não deveria executar')},async base=>{
  assert.equal((await fetch(`${base}/projects/${project}/segment-sets`)).status,401);
},{authorize:(_request,_response,next)=>next(Object.assign(new Error('Sessao nao autorizada.'),{statusCode:401}))}));

test('planilhas seguem como binário e chegam inteiras ao serviço',()=>{
  const received=[],content=Buffer.from([80,75,3,4,255]),judgement={workbook:async()=>content,importAnswers:async(...args)=>{received.push(args);return {id:other};},create:async()=>assert.fail('não deveria executar')};
  const references={commit:async(...args)=>{received.push(args);return {sha256:'x'};}};
  return withServer({},async base=>{
    const round=`${base}/projects/${project}/judgement-rounds/${other}`,download=await fetch(`${round}/judges/A1/workbook.xlsx`);
    assert.match(download.headers.get('content-type'),/spreadsheetml/);assert.deepEqual(Buffer.from(await download.arrayBuffer()),content);
    assert.equal((await upload(`${round}/judges/A1/answers`,'POST',content)).status,201);
    assert.equal((await upload(`${base}/projects/${project}/references/requirements/segment-sets/${other}/commitment`,'POST',content)).status,201);
    assert.deepEqual(received,[[project,other,'A1',content],[project,'requirements',other,content]]);
    assert.equal((await fetch(`${round}/judges/A1/answers`,{method:'POST'})).status,400);
    const invalid=await fetch(`${base}/projects/${project}/judgement-rounds`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({execution_ids:['x']})});
    assert.equal(invalid.status,400);
  },{judgement,references});
});
