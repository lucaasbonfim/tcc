import {readFileSync,readdirSync} from 'node:fs';
import {sha256} from '../../../../shared/execution-protocol.js';

const read=name=>readFileSync(new URL(`./instructions/${name}.md`,import.meta.url),'utf8').replace(/\r\n/g,'\n').trim();
// O agente central reúne as tarefas dos Agentes 1, 2 e 3 com o mesmo texto.
export const AGENT_TASKS=Object.freeze({agent1:['analise','casos','devolucao'],agent2:['testes'],agent3:['revisao'],agent4:['avaliacao'],
  central:['analise','casos','devolucao','testes','revisao']});

export function agentInstructions(agent) {
  const tasks=AGENT_TASKS[agent];
  if(!tasks)throw new Error(`Agente desconhecido: ${agent}`);
  return [read(`papel-${agent}`),read('entrada'),`# Regras\n\n${tasks.map(task=>read(`tarefa-${task}`)).join('\n\n')}`,read('restricoes')].join('\n\n')+'\n';
}
// Hash de cada arquivo de instruções, como está no repositório (sem diferença de fim de linha).
export function instructionFiles() {
  return Object.fromEntries(readdirSync(new URL('./instructions/',import.meta.url)).filter(name=>name.endsWith('.md')).sort().map(name=>[name,sha256(read(name.slice(0,-3)))]));
}
// Identidade de todas as instruções, gravada na configuração da execução.
export function instructionsManifest() {
  return Object.fromEntries(Object.keys(AGENT_TASKS).map(agent=>[agent,sha256(agentInstructions(agent))]));
}
