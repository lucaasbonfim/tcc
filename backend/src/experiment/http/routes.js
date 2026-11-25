import {Router,raw} from 'express';
import rateLimit from 'express-rate-limit';
import {requireAdmin} from '../../middlewares/auth.js';
import {trustedOrigin} from '../../middlewares/trustedOrigin.js';
import {assert,fail,uuid} from '../../research/shared/errors.js';

const MAX_FILE='8mb';
function jsonFile(request) {
  assert(Buffer.isBuffer(request.body) && request.body.length>0,'Envie o arquivo JSON.');
  try{return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(request.body).replace(/^﻿/,''));}
  catch{return fail(422,'Arquivo não é um JSON válido em UTF-8.');}
}

export function createExperimentRouter({segmentSets,executions,authorize=requireAdmin,origin=trustedOrigin,requestLimit=300,importLimit=60}) {
  const router=Router(),handler=action=>async(request,response)=>response.json({data:await action(request)});
  const limit=(value,message)=>rateLimit({windowMs:15*60*1000,limit:value,message:{error:message}});
  router.use(authorize,origin,limit(requestLimit,'Limite de requisições atingido. Tente mais tarde.'));
  const imports=limit(importLimit,'Limite de importações atingido. Tente mais tarde.');
  // O arquivo segue como binário para não depender do limite geral de corpo JSON da API.
  const file=raw({type:'application/octet-stream',limit:MAX_FILE,inflate:false});
  for(const name of ['projectId','documentId','setId','executionId'])router.param(name,(_request,_response,next,value)=>{uuid(value);next();});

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
  router.post('/projects/:projectId/executions/:executionId/retry',handler(({params})=>executions.retry(params.projectId,params.executionId)));
  router.get('/projects/:projectId/executions/:executionId/export.json',async({params},response)=>{
    const data=await executions.detail(params.projectId,params.executionId);
    response.attachment(`execucao-${params.executionId}.json`).type('application/json').send(JSON.stringify(data,null,2));
  });
  router.get('/projects/:projectId/tables/:table.csv',async({params,query},response)=>{
    const ids=typeof query.executions==='string' && query.executions ? query.executions.split(',').map(uuid) : [];
    response.attachment(`${params.table.replace(/[^a-z0-9_]/g,'')}.csv`).type('text/csv').send(await executions.table(params.projectId,params.table,ids));
  });
  return router;
}
