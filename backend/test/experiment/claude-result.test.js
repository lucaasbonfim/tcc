import test from 'node:test';
import assert from 'node:assert/strict';
import {readResult} from '../../src/experiment/claude/result.js';

const model='claude-sonnet-5-5';
const init={type:'system',subtype:'init',session_id:'s1',claude_code_version:'2.1.330',tools:['Read','StructuredOutput'],mcp_servers:[]};
const assistant=(name=model,extra={})=>({type:'assistant',message:{model:name,content:[]},...extra});
const result=(extra={})=>({type:'result',subtype:'success',is_error:false,session_id:'s1',num_turns:3,duration_ms:10,duration_api_ms:8,total_cost_usd:0.02,
  usage:{input_tokens:4,output_tokens:154,cache_read_input_tokens:2142,cache_creation_input_tokens:214,cache_creation:{ephemeral_1h_input_tokens:200,ephemeral_5m_input_tokens:14}},
  modelUsage:{[model]:{outputTokens:394}},permission_denials:[],structured_output:{a:1},...extra});
const lines=(...events)=>events.map(event=>JSON.stringify(event)).join('\n');

test('resposta válida separa o uso da chamada do acumulado da sessão',()=>{
  const read=readResult(lines(init,assistant(),result()));
  assert.equal(read.failure,null);assert.deepEqual(read.output,{a:1});
  assert.deepEqual(read.usage,{input:4,output:154,cache_read:2142,cache_creation:214,cache_creation_1h:200});
  assert.equal(read.session_usage[model].outputTokens,394);
  assert.deepEqual(read.response_models,[model]);assert.deepEqual(read.auxiliary_models,[]);
  assert.equal(read.claude_code_version,'2.1.330');
});

test('modelo auxiliar é registrado e não invalida a resposta',()=>{
  const read=readResult(lines(init,assistant(),result({modelUsage:{[model]:{},'claude-haiku-5-5':{}}})));
  assert.equal(read.failure,null);assert.deepEqual(read.auxiliary_models,['claude-haiku-5-5']);
});

test('resposta produzida por outro modelo é divergente',()=>{
  assert.equal(readResult(lines(init,assistant(),assistant('claude-opus-5-5'),result())).failure,'model_mismatch');
  assert.equal(readResult(lines(init,assistant(model),assistant('claude-haiku-5-5',{parent_tool_use_id:'t1'}),result())).failure,null);
});

test('falhas são distinguidas',()=>{
  assert.equal(readResult('').failure,'process_error');
  assert.equal(readResult(lines(init,assistant(),result({structured_output:undefined}))).failure,'missing_output');
  assert.equal(readResult(lines(init,assistant(),result({subtype:'error_max_turns',is_error:true}))).failure,'max_turns');
  assert.equal(readResult(lines(init,assistant('<synthetic>'),result({is_error:true,result:'Prompt is too long'}))).failure,'context_exceeded');
  assert.equal(readResult(lines(init,result({is_error:true,result:'erro'}))).failure,'process_error');
});

test('limite da assinatura informa quando reinicia',()=>{
  const limit={type:'rate_limit_event',rate_limit_info:{status:'rejected',rateLimitType:'five_hour',resetsAt:1795569600,isUsingOverage:false,
    unifiedWindows:{five_hour:{utilization:1,resetsAt:1795569600}}}};
  const expected={status:'rejected',type:'five_hour',resets_at:new Date(1795569600000).toISOString(),using_credits:false,
    windows:{five_hour:{utilization:1,resets_at:new Date(1795569600000).toISOString()}}};
  const read=readResult(lines(init,limit,result({is_error:true,api_error_status:429})));
  assert.equal(read.failure,'usage_limit');assert.deepEqual(read.rate_limit,expected);
  assert.equal(readResult(lines(init,limit)).failure,'usage_limit');
});

test('uso de créditos pagos invalida a chamada',()=>{
  const info={type:'rate_limit_event',rate_limit_info:{status:'allowed',isUsingOverage:true}};
  assert.equal(readResult(lines(init,info,assistant(),result())).failure,'paid_credits');
});

test('correções de formato são contadas e o esgotamento é distinguido',()=>{
  const use=(id,name,input)=>({type:'assistant',message:{model,content:[{type:'tool_use',id,name,input}]}});
  const answer=(id,is_error,content)=>({type:'user',message:{content:[{type:'tool_result',tool_use_id:id,is_error,content}]}});
  const events=[init,use('r','Read',{file_path:'segmentos.json'}),answer('r',false,'ok'),use('a','StructuredOutput',{}),answer('a',true,'campo ausente'),use('b','StructuredOutput',{}),answer('b',false,'ok')];
  const read=readResult(lines(...events,result()));
  assert.equal(read.failure,null);assert.deepEqual(read.format_errors,['campo ausente']);
  assert.deepEqual(read.tool_uses,[{tool:'Read',input:{file_path:'segmentos.json'},failed:false,message:null}]);
  const exhausted=result({subtype:'error_max_structured_output_retries',is_error:true,structured_output:undefined});
  assert.equal(readResult(lines(...events,exhausted)).failure,'format_exhausted');
});

test('compactações, recusas e linhas inválidas ficam registradas',()=>{
  const denied=result({permission_denials:[{tool_name:'Read',tool_input:{file_path:'x'}}]});
  const read=readResult(`${lines(init,{type:'system',subtype:'compact_boundary'},assistant(),denied)}\nnao-json`);
  assert.equal(read.compactions,1);assert.equal(read.denied_tools[0].tool,'Read');assert.equal(read.invalid_lines,1);
});
