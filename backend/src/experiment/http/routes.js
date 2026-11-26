import {Router,raw} from 'express';
import rateLimit from 'express-rate-limit';
import {requireAdmin} from '../../middlewares/auth.js';
import {trustedOrigin} from '../../middlewares/trustedOrigin.js';
import {assert,fail,uuid} from '../../research/shared/errors.js';

const MAX_FILE='8mb',XLSX='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
function jsonFile(request) {
  assert(Buffer.isBuffer(request.body) && request.body.length>0,'Envie o arquivo JSON.');
  try{return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(request.body).replace(/^﻿/,''));}
  catch{return fail(422,'Arquivo não é um JSON válido em UTF-8.');}
}

export function createExperimentRouter({segmentSets,executions,references,judgement,segmentChecks,authorize=requireAdmin,origin=trustedOrigin,requestLimit=300,importLimit=60}) {
  const router=Router(),handler=action=>async(request,response)=>response.json({data:await action(request)});
  const limit=(value,message)=>rateLimit({windowMs:15*60*1000,limit:value,message:{error:message}});
  router.use(authorize,origin,limit(requestLimit,'Limite de requisições atingido. Tente mais tarde.'));
  const imports=limit(importLimit,'Limite de importações atingido. Tente mais tarde.');
  // O arquivo segue como binário para não depender do limite geral de corpo JSON da API.
  const file=raw({type:'application/octet-stream',limit:MAX_FILE,inflate:false});
  for(const name of ['projectId','documentId','setId','executionId','roundId'])router.param(name,(_request,_response,next,value)=>{uuid(value);next();});

  router.get('/projects/:projectId/segment-sets',handler(({params})=>segmentSets.list(params.projectId)));
  router.get('/projects/:projectId/segment-sets/:setId',handler(({params})=>segmentSets.detail(params.projectId,params.setId)));
  router.post('/projects/:projectId/documents/:documentId/segment-sets',imports,file,async(request,response)=>
    response.status(201).json({data:await segmentSets.import(request.params.projectId,request.params.documentId,jsonFile(request))}));
  router.put('/projects/:projectId/segment-sets/:setId/rules',imports,file,
    handler(request=>segmentSets.importRules(request.params.projectId,request.params.setId,jsonFile(request))));
  router.post('/projects/:projectId/segment-sets/:setId/segments/:internalId/confirmation',
    handler(({params,body})=>segmentSets.confirm(params.projectId,params.setId,params.internalId,body ?? {})));
  router.post('/projects/:projectId/segment-sets/:setId/freeze',handler(({params})=>segmentSets.freeze(params.projectId,params.setId)));

  router.get('/projects/:projectId/executions',handler(({params})=>executions.list(params.projectId)));
  router.post('/projects/:projectId/executions',imports,async(request,response)=>{
    assert(request.body && typeof request.body==='object' && !Array.isArray(request.body),'Envie um objeto JSON.');
    uuid(request.body.segment_set_id);uuid(request.body.code_version_id);
    response.status(201).json({data:await executions.create(request.params.projectId,request.body)});
  });
  router.get('/projects/:projectId/executions/:executionId',handler(({params})=>executions.detail(params.projectId,params.executionId)));
  router.post('/projects/:projectId/executions/:executionId/cancel',handler(({params})=>executions.cancel(params.projectId,params.executionId)));
  router.post('/projects/:projectId/executions/:executionId/redo',async({params},response)=>response.status(201).json({data:await executions.redo(params.projectId,params.executionId)}));
  router.post('/projects/:projectId/executions/:executionId/retry',handler(({params})=>executions.retry(params.projectId,params.executionId)));
  router.get('/projects/:projectId/executions/:executionId/export.json',async({params},response)=>{
    const data=await executions.detail(params.projectId,params.executionId);
    response.attachment(`execucao-${params.executionId}.json`).type('application/json').send(JSON.stringify(data,null,2));
  });
  router.get('/projects/:projectId/tables/:table.csv',async({params,query},response)=>{
    const ids=typeof query.executions==='string' && query.executions ? query.executions.split(',').map(uuid) : [];
    response.attachment(`${params.table.replace(/[^a-z0-9_]/g,'')}.csv`).type('text/csv').send(await executions.table(params.projectId,params.table,ids));
  });

  const workbook=request=>{assert(Buffer.isBuffer(request.body) && request.body.length>0,'Envie a planilha.');return request.body;};
  const sendWorkbook=(response,name,buffer)=>response.attachment(`${name}.xlsx`).type(XLSX).send(buffer);
  const object=body=>{assert(body && typeof body==='object' && !Array.isArray(body),'Envie um objeto JSON.');return body;};
  const check='/projects/:projectId/segment-sets/:setId/check';
  router.get(check,handler(({params})=>segmentChecks.status(params.projectId,params.setId)));
  router.post(check,imports,async({params,body},response)=>response.status(201).json({data:await segmentChecks.create(params.projectId,params.setId,object(body))}));
  router.get(`${check}/workbook.xlsx`,async({params},response)=>sendWorkbook(response,'conferencia-segmentos',await segmentChecks.workbook(params.projectId,params.setId)));
  router.post(`${check}/answers`,imports,file,async(request,response)=>
    response.status(201).json({data:await segmentChecks.importAnswers(request.params.projectId,request.params.setId,workbook(request))}));

  router.get('/projects/:projectId/references',handler(({params})=>references.status(params.projectId)));
  router.get('/projects/:projectId/references/:kind/segment-sets/:setId/template.xlsx',async({params},response)=>
    sendWorkbook(response,`gabarito-${params.kind}`,await references.template(params.projectId,params.kind,params.setId)));
  router.post('/projects/:projectId/references/:kind/segment-sets/:setId/commitment',imports,file,async(request,response)=>{
    const {projectId,kind,setId}=request.params;response.status(201).json({data:await references.commit(projectId,kind,setId,workbook(request))});
  });
  router.post('/projects/:projectId/references/:kind/segment-sets/:setId/content',imports,file,async(request,response)=>{
    const {projectId,kind,setId}=request.params;response.status(201).json({data:await references.import(projectId,kind,setId,workbook(request))});
  });

  const round='/projects/:projectId/judgement-rounds/:roundId';
  router.get('/projects/:projectId/judgement-rounds',handler(({params})=>judgement.list(params.projectId)));
  router.post('/projects/:projectId/judgement-rounds',imports,async(request,response)=>{
    const body=object(request.body);if(Array.isArray(body.execution_ids))body.execution_ids.forEach(uuid);
    response.status(201).json({data:await judgement.create(request.params.projectId,body)});
  });
  router.get(round,handler(({params})=>judgement.summary(params.projectId,params.roundId)));
  router.get(`${round}/judges/:judge/workbook.xlsx`,async({params},response)=>
    sendWorkbook(response,`julgamento-${params.judge}`,await judgement.workbook(params.projectId,params.roundId,params.judge)));
  router.post(`${round}/judges/:judge/answers`,imports,file,async(request,response)=>{
    const {projectId,roundId,judge}=request.params;response.status(201).json({data:await judgement.importAnswers(projectId,roundId,judge,workbook(request))});
  });
  router.get(`${round}/discussion`,handler(({params})=>judgement.discussion(params.projectId,params.roundId)));
  router.put(`${round}/items/:code/decision`,handler(({params,body})=>judgement.consolidate(params.projectId,params.roundId,params.code,object(body))));
  router.get(`${round}/results.csv`,async({params},response)=>
    response.attachment(`julgamento-${params.roundId}.csv`).type('text/csv').send(await judgement.csv(params.projectId,params.roundId)));
  return router;
}
