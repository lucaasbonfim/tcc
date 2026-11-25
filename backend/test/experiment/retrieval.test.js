import test from 'node:test';
import assert from 'node:assert/strict';
import {createEmbeddings} from '../../src/experiment/retrieval/embeddings.js';
import {splitIdentifiers} from '../../src/experiment/retrieval/indexes.js';
import {fuse} from '../../src/experiment/retrieval/search.js';

const api=(routes,options)=>createEmbeddings({url:'http://127.0.0.1:11434',model:'modelo',...options},{fetchImpl:async(url,request)=>{
  const answer=routes[url.pathname];
  return new Response(JSON.stringify(typeof answer==='function' ? answer(JSON.parse(request.body)) : answer ?? {}),{status:answer===undefined ? 404 : 200});
}});

test('modelo é identificado pelo hash e precisa estar instalado',async()=>{
  const tags={models:[{name:'modelo:latest',digest:'abc'}]};
  assert.deepEqual(await api({'/api/tags':tags,'/api/version':{version:'1.0'}}).identity(),{model:'modelo:latest',digest:'abc',ollama_version:'1.0'});
  await assert.rejects(api({'/api/tags':{models:[]},'/api/version':{version:'1.0'}}).identity(),/não instalado/);
  await assert.rejects(api({},{model:undefined}).identity(),/não configurado/);
  await assert.rejects(api({},{url:'http://example.com'}).identity(),/local/);
});

test('representações são pedidas em lotes, sem truncar, e conferidas',async()=>{
  const sizes=[],embed=({input,truncate})=>{assert.equal(truncate,false);sizes.push(input.length);return {embeddings:input.map(text=>[text.length,1])};};
  assert.equal((await api({'/api/embed':embed}).embed(Array.from({length:20},(_,i)=>'x'.repeat(i+1)))).length,20);
  assert.deepEqual(sizes,[16,4]);
  await assert.rejects(api({'/api/embed':()=>({embeddings:[[1]]})}).embed(['a','b']),/inválidas/);
  await assert.rejects(api({'/api/embed':({input})=>({embeddings:input.map((_,i)=>Array(i+1).fill(1))})}).embed(['a','b']),/dimensões/);
});

test('fusão considera a posição nas duas listas e desempata pelo identificador',()=>{
  const result=fuse(['a','b','c'],['c','a','d'],4);
  assert.deepEqual(result.map(item=>item.key),['a','c','b','d']);
  assert.deepEqual([result[0].vector_rank,result[0].text_rank],[1,2]);assert.equal(result[2].text_rank,null);
  assert.deepEqual(fuse(['z'],['a'],2).map(item=>item.key),['a','z']);
  assert.equal(fuse(['a','b'],[],1).length,1);
});

test('identificadores de código são separados em palavras',()=>{
  assert.equal(splitIdentifiers('buscarCursoPorId'),'buscarCursoPorId buscar Curso Por Id');
  assert.match(splitIdentifiers('AlunoService.valor_multa'),/ Aluno Service valor multa$/);
});
