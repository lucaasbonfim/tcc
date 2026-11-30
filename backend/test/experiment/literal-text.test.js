import test from 'node:test';
import assert from 'node:assert/strict';
import {checkLiteralText,uncoveredLines} from '../../src/experiment/inputs/literal-text.js';

const pages=[
  {page:1,text:'1\n[RF001] Registrar usuários.\nO sistema deve permitir que o\nadministrador registre usuários.'},
  {page:2,text:'2\nPré condição: estar logado no sistema.\nTexto de introdução que não pertence a requisito algum.'},
];
const segment=(literal_text,pagesList=[1],transcribed=false)=>({literal_text,pages:pagesList,transcribed});

test('ignora espaços e quebras, mas não palavras diferentes',()=>{
  assert.deepEqual(checkLiteralText([segment('O sistema deve permitir que o administrador\n registre usuários.'),segment('O sistema deve permitir que o professor registre usuários.')],pages),['found','not_found']);
});

test('texto que atravessa páginas é encontrado apesar do número da página',()=>{
  assert.deepEqual(checkLiteralText([segment('registre usuários. Pré condição: estar logado no sistema.',[1,2])],pages),['found']);
});

test('texto em página errada não é aceito e transcrição é distinguida',()=>{
  assert.deepEqual(checkLiteralText([segment('Pré condição: estar logado no sistema.',[1]),segment('texto da imagem',[1],true)],pages),['not_found','transcribed']);
});

test('lista o que ficou fora dos segmentos',()=>{
  const result=uncoveredLines([segment('O sistema deve permitir que o administrador registre usuários.'),segment('Pré condição: estar logado no sistema.',[2])],pages);
  assert.deepEqual(result.lines.map(line=>line.page),[1,2]);assert.equal(result.total,2);
  assert.match(result.lines[0].text,/RF001/);assert.match(result.lines[1].text,/introdução/);
});
