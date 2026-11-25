import test from 'node:test';
import assert from 'node:assert/strict';
import {AGENT_TASKS,agentInstructions,instructionsManifest} from '../../src/experiment/agents/instructions.js';
import {CLASSIFICATIONS,FINDING_TYPES,RETURN_ANSWERS,RETURN_EVIDENCE} from '../../src/experiment/agents/contracts.js';

const rules=agent=>agentInstructions(agent).match(/# Regras\n\n([^]*?)\n\n# Restrições/)[1];
const task=(agent,name)=>rules(agent).split(/(?=^## Tarefa: )/m).find(part=>part.startsWith(`## Tarefa: ${name}\n`))?.trim();

test('toda instrução tem papel, entrada, regras, restrições e formato',()=>{
  for(const agent of Object.keys(AGENT_TASKS))for(const section of ['# Papel','# Entrada','# Regras','# Restrições','# Formato de saída'])
    assert.equal(agentInstructions(agent).split(`${section}\n`).length,2,`${agent}: ${section}`);
});

test('as tarefas têm o mesmo texto nas duas configurações',()=>{
  for(const [agent,name] of [['agent1','analise'],['agent1','casos'],['agent1','devolucao'],['agent2','testes'],['agent2','correcao'],['agent3','revisao']]) {
    assert.ok(task(agent,name),`${agent}: ${name}`);assert.equal(task('central',name),task(agent,name));
  }
  assert.equal(task('central','avaliacao'),undefined);
});

test('instruções e contratos usam os mesmos valores',()=>{
  const includes=(content,values)=>{for(const value of values)assert.ok(content.includes(`\`${value}\``),value);};
  includes(task('agent1','analise'),FINDING_TYPES);includes(task('agent4','avaliacao'),CLASSIFICATIONS);includes(task('agent1','devolucao'),RETURN_ANSWERS);
  for(const [reason,evidence] of Object.entries(RETURN_EVIDENCE)) {
    const line=task('agent4','avaliacao').split('\n').find(text=>text.includes(`\`${reason}\``));includes(line,evidence);
  }
});

test('somente o avaliador conhece as classificações, e nenhuma instrução cita gabarito',()=>{
  for(const agent of ['agent1','agent2','agent3','central'])assert.ok(!agentInstructions(agent).includes('erro_de_ambiente'),agent);
  for(const agent of Object.keys(AGENT_TASKS))assert.doesNotMatch(agentInstructions(agent),/gabarito|defeito inserido/i);
});

test('identidade muda com o conteúdo e cobre todos os agentes',()=>{
  const manifest=instructionsManifest();
  assert.deepEqual(Object.keys(manifest).sort(),['agent1','agent2','agent3','agent4','central']);
  assert.equal(new Set(Object.values(manifest)).size,5);assert.throws(()=>agentInstructions('agent5'),/desconhecido/);
});
