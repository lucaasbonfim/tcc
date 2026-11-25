import test from 'node:test';
import assert from 'node:assert/strict';
import {parseSegmentsFile} from '../../src/experiment/inputs/segments-file.js';

const document={sha256:'a'.repeat(64),page_count:10};
const segment=(extra={})=>({id_interno:'PROJ-S001',id_original:'RF001',tipo:'Requisito funcional',paginas:[2],texto_literal:'  O sistema deve...  ',transcricao_de_imagem:false,...extra});
const file=(segmentos,extra={})=>({versao_formato:'1',documento_sha256:document.sha256,segmentos,...extra});
const refused=(value,pattern)=>assert.throws(()=>parseSegmentsFile(value,document),error=>error.statusCode===422 && pattern.test(error.message));

test('preserva o texto literal e os atributos não informados',()=>{
  const {segments,warnings}=parseSegmentsFile(file([segment({id_original:null,tipo:null})]),document);
  assert.deepEqual(segments,[{internal_id:'PROJ-S001',original_id:null,kind:null,pages:[2],literal_text:'  O sistema deve...  ',transcribed:false}]);
  assert.deepEqual(warnings,[]);
});

test('identificador original repetido é aceito com aviso',()=>{
  const {warnings}=parseSegmentsFile(file([segment(),segment({id_interno:'PROJ-S002'})]),document);
  assert.match(warnings[0],/RF001 \(PROJ-S001, PROJ-S002\)/);
});

test('recusa identificador interno repetido ou fora do formato',()=>{
  refused(file([segment(),segment()]),/repetido/);
  refused(file([segment({id_interno:'S1'})]),/PROJETO-S001/);
});

test('recusa documento diferente, páginas inexistentes e campos desconhecidos',()=>{
  refused(file([segment()],{documento_sha256:'b'.repeat(64)}),/não corresponde/);
  for(const paginas of [[],[0],[11],[3,2],['2']])refused(file([segment({paginas})]),/páginas crescentes/);
  refused(file([segment({resumo:'x'})]),/campo desconhecido/);
  refused(file([]),/1 a 2000/);refused([],/objeto JSON/);refused(file([segment()],{versao_formato:'2'}),/versao_formato/);
});

test('lista vários erros de uma vez',()=>{
  refused(file([segment({texto_literal:' ',transcricao_de_imagem:'não'})]),/texto_literal[\s\S]*transcricao_de_imagem/);
});
