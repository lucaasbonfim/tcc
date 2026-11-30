import test from 'node:test';
import assert from 'node:assert/strict';
import {parseRulesFile} from '../../src/experiment/inputs/rules-file.js';

const segments=['PROJ-S001','PROJ-S002'];
const rule=(extra={})=>({id_regra:'PROJ-R01',enunciado:'A multa é de 2 reais por dia.',segmentos:['PROJ-S001'],...extra});
const file=(...regras)=>({versao_formato:'1',regras});
const refused=(value,pattern)=>assert.throws(()=>parseRulesFile(value,segments),error=>error.statusCode===422 && pattern.test(error.message));

test('duas regras podem usar o mesmo segmento e uma regra pode usar vários',()=>{
  const rules=parseRulesFile(file(rule(),rule({id_regra:'PROJ-R02',segmentos:['PROJ-S001','PROJ-S002']})),segments);
  assert.deepEqual(rules.map(item=>[item.code,item.segments.length]),[['PROJ-R01',1],['PROJ-R02',2]]);
});

test('recusa identificadores, enunciados e vínculos inválidos',()=>{
  refused(file(rule({id_regra:'R1'})),/PROJETO-R01/);
  refused(file(rule(),rule()),/repetido/);
  refused(file(rule({enunciado:' '})),/enunciado/);
  refused(file(rule({segmentos:[]})),/ao menos um/);
  refused(file(rule({segmentos:['PROJ-S001','PROJ-S001']})),/repetição/);
  refused(file(rule({segmentos:['PROJ-S009']})),/inexistente/);
  refused(file(),/1 a 200/);refused(null,/objeto JSON/);refused(file(rule({prioridade:'alta'})),/desconhecido/);
});
