import test from 'node:test';
import assert from 'node:assert/strict';
import {agreement,krippendorffAlpha,percentAgreement} from '../../src/experiment/metrics/agreement.js';

const repeat=(values,times)=>Array.from({length:times},()=>values);
const close=(actual,expected)=>assert.ok(Math.abs(actual-expected)<0.0005,`${actual} em vez de ${expected}`);

test('90% de concordância com respostas concentradas dá alfa bem menor',()=>{
  const units=[...repeat(['Correto','Correto'],85),...repeat(['Correto','Incorreto'],5),...repeat(['Incorreto','Correto'],5),...repeat(['Incorreto','Incorreto'],5)];
  assert.equal(percentAgreement(units),0.9);close(krippendorffAlpha(units),0.4472);
});

test('confere com o exemplo publicado por Krippendorff, com quatro avaliadores e respostas ausentes',()=>{
  // Dados nominais de "Computing Krippendorff's Alpha-Reliability" (exemplo C): alfa = 0,743.
  const raters=['1 2 3 3 2 1 4 1 2 . . .','1 2 3 3 2 2 4 1 2 5 . 3','. 3 3 3 2 3 4 2 2 5 1 .','1 2 3 3 2 4 4 1 2 5 1 .'].map(row=>row.split(' ').map(value=>value==='.' ? null : value));
  const units=raters[0].map((_,index)=>raters.map(row=>row[index]));
  close(krippendorffAlpha(units),0.743);assert.equal(agreement(units).compared,11);
});

test('concordância total, discordância total e respostas sem variação',()=>{
  assert.equal(krippendorffAlpha([['a','a'],['b','b']]),1);
  assert.ok(krippendorffAlpha([['a','b'],['b','a']])<0);
  assert.equal(krippendorffAlpha([['a','a'],['a','a']]),null);assert.equal(percentAgreement([['a','a'],['a','a']]),1);
});

test('item julgado por um só não entra na conta e fica registrado',()=>{
  assert.deepEqual(agreement([['a','a'],['a',null],[null,null],['b','a']]),{items:4,compared:2,not_compared:2,agreed:1,percent:0.5,alpha:krippendorffAlpha([['a','a'],['b','a']])});
  assert.deepEqual(agreement([]),{items:0,compared:0,not_compared:0,agreed:0,percent:null,alpha:null});
});
