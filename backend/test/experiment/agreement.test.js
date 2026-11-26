import test from 'node:test';
import assert from 'node:assert/strict';
import {agreement,gwetAC1,percentAgreement} from '../../src/experiment/metrics/agreement.js';

const repeat=(values,times)=>Array.from({length:times},()=>values);
const close=(actual,expected,tolerance=0.0005)=>assert.ok(Math.abs(actual-expected)<tolerance,`${actual} em vez de ${expected}`);
const YES_NO=['Correto','Incorreto'];

test('confere com o exemplo publicado por Gwet, com três categorias',()=>{
  // Tabela B1 de Gwet (2016, apêndice B): 15 itens, categorias 1, 2 e 3. O artigo obtém pa = 0,867 e pe = 0,266
  // entre os avaliadores 1 e 2 (AC1 = 0,818) e AC1 = 0,728 entre os avaliadores 1 e 3.
  const [first,second,third]=['1 1 1 1 3 1 1 1 1 2 1 2 2 3 3','1 1 1 1 3 1 1 1 1 2 1 3 2 3 1','2 1 1 1 3 1 1 1 1 2 1 1 2 3 1'].map(row=>row.split(' '));
  const pair=other=>first.map((value,index)=>[value,other[index]]),categories=['1','2','3'];
  close(gwetAC1(pair(second),categories),0.818,0.001);close(gwetAC1(pair(third),categories),0.728,0.001);
});

test('90% de concordância com respostas concentradas mantém o AC1 alto',()=>{
  const units=[...repeat(['Correto','Correto'],85),...repeat(['Correto','Incorreto'],5),...repeat(['Incorreto','Correto'],5),...repeat(['Incorreto','Incorreto'],5)];
  // pa = 0,9; p(Correto) = 0,9; pe = 2 x 0,9 x 0,1 = 0,18; AC1 = 0,72/0,82.
  assert.equal(percentAgreement(units),0.9);close(gwetAC1(units,YES_NO),0.72/0.82);
});

test('respostas ausentes, três avaliadores e casos sem cálculo',()=>{
  // O terceiro item tem só uma resposta: entra em p_k, mas não em pa.
  const units=[['a','a','a'],['a','b',null],['b',null,null],['b','b','a']],categories=['a','b'];
  const pa=(1+0+2/6)/3,share=(1+0.5+0+1/3)/4,pe=2*share*(1-share);
  close(gwetAC1(units,categories),(pa-pe)/(1-pe));
  assert.equal(gwetAC1([['a','a'],['b','b']],categories),1);
  assert.equal(gwetAC1([['a',null]],categories),null);assert.equal(gwetAC1([['a','a']],['a']),null);
});

test('item julgado por um só não entra na comparação e fica registrado',()=>{
  assert.deepEqual(agreement([['a','a'],['a',null],[null,null],['b','a']],['a','b']),{items:4,compared:2,not_compared:2,agreed:1,percent:0.5,ac1:gwetAC1([['a','a'],['a',null],['b','a']],['a','b'])});
  assert.deepEqual(agreement([],['a','b']),{items:0,compared:0,not_compared:0,agreed:0,percent:null,ac1:null});
});
