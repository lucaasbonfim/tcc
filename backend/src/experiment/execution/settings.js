import {randomUUID} from 'node:crypto';
import {sha256} from '../../../../shared/execution-protocol.js';
import {assert,transaction} from '../../research/shared/errors.js';
import * as contracts from '../agents/contracts.js';
import {instructionFiles,instructionsManifest} from '../agents/instructions.js';
import {TASK_LIMITS} from '../agents/tasks.js';
import {CLAUDE_MODEL,EFFORT_LEVELS} from '../claude/arguments.js';
import {MAX_FORMAT_CORRECTIONS} from '../claude/environment.js';
import {RANK_CONSTANT} from '../retrieval/search.js';

export const CONFIGURATIONS=Object.freeze(['centralized','multi_agent']);
const integer=(value,minimum,maximum,name)=>{assert(Number.isInteger(value) && value>=minimum && value<=maximum,`${name}: informe um inteiro de ${minimum} a ${maximum}.`,422);return value;};
export const schemasManifest=()=>Object.fromEntries(Object.entries(contracts).filter(([name])=>name.endsWith('_SCHEMA')).map(([name,schema])=>[name,sha256(schema)]));

// Tudo o que precisa ser igual entre repetições e configurações fica aqui e é identificado por hash.
// A configuração (centralizada ou multiagente) e a repetição ficam fora do hash de propósito.
export function buildSettings(input,environment) {
  const {embedding,claudeCodeVersion,application}=environment;
  assert(EFFORT_LEVELS.includes(input.effort),'Nível de esforço inválido.',422);
  assert(/^\d+\.\d+\.\d+/.test(claudeCodeVersion ?? ''),'Versão do Claude Code não identificada.',503);
  assert(embedding?.digest,'Modelo de embeddings não identificado.',503);
  assert(/^[a-f0-9]{40}$/.test(application?.commit ?? ''),'Commit da aplicação não identificado.',503);
  return {model:CLAUDE_MODEL,effort:input.effort,claude_code_version:claudeCodeVersion,
    review_rounds:integer(input.review_rounds,0,10,'Rodadas de revisão'),correction_cycles:integer(input.correction_cycles,0,10,'Ciclos de correção'),
    format_corrections:MAX_FORMAT_CORRECTIONS,task_limits:TASK_LIMITS,
    retrieval:{requirements:integer(input.retrieved_segments,1,50,'Segmentos recuperados'),code:integer(input.retrieved_code_units,1,50,'Unidades de código recuperadas'),
      rank_constant:RANK_CONSTANT,embedding_model:embedding.model,embedding_digest:embedding.digest},
    executor_limits:input.executor_limits ?? null,application,instructions:instructionsManifest(),instruction_files:instructionFiles(),schemas:schemasManifest()};
}

// Ordem das configurações numa repetição. A configuração que começa alterna entre os projetos e, dentro de um
// projeto, entre as repetições, para que nenhuma rode sempre antes da outra. Com uma execução por projeto, só a
// alternância entre projetos tem efeito.
export const orderFor=(configurations,repetition,project)=>(repetition+project)%2===1 ? configurations : [...configurations].reverse();

export function createExecutionSettings({pool,environment}) {
  return {
    // Cria as repetições das configurações pedidas, com a mesma configuração congelada.
    async create(input) {
      const configurations=input.configurations ?? CONFIGURATIONS,repetitions=integer(input.repetitions,1,30,'Repetições');
      assert(Array.isArray(configurations) && configurations.length>0 && configurations.every(item=>CONFIGURATIONS.includes(item)) && new Set(configurations).size===configurations.length,'Configuração inválida.',422);
      const settings=buildSettings(input,await environment()),hash=sha256(settings);
      return transaction(pool,async db=>{
        const set=(await db.query('SELECT * FROM experiment.segment_sets WHERE id=$1 FOR SHARE',[input.segment_set_id])).rows[0];
        assert(set,'Conjunto de segmentos não encontrado.',404);
        assert(set.status==='frozen','Congele o conjunto de segmentos antes de executar.',409);
        const version=(await db.query('SELECT id FROM research.code_versions WHERE id=$1 AND project_id=$2',[input.code_version_id,set.project_id])).rows[0];
        assert(version,'Versão do código não pertence ao projeto.',422);
        // A numeração continua a das execuções já criadas nas mesmas condições, para que pedir mais repetições
        // não crie outra "repetição 1". O número é o mesmo nas duas configurações.
        await db.query('SELECT 1 FROM research.projects WHERE id=$1 FOR UPDATE',[set.project_id]);
        const last=(await db.query(`SELECT COALESCE(max(repetition),0) AS n FROM experiment.executions WHERE project_id=$1 AND segment_set_id=$2 AND code_version_id=$3
          AND settings_sha256=$4`,[set.project_id,set.id,version.id,hash])).rows[0].n;
        // Posição do projeto na sequência em que os projetos começaram a ser executados.
        const project=(await db.query(`SELECT count(DISTINCT o.project_id)::int AS n FROM experiment.executions o WHERE o.project_id<>$1
          AND o.queue_position<COALESCE((SELECT min(queue_position) FROM experiment.executions WHERE project_id=$1),9223372036854775807)`,[set.project_id])).rows[0].n;
        const created=[];
        for(let repetition=last+1;repetition<=last+repetitions;repetition++)for(const configuration of orderFor(configurations,repetition,project))
          created.push((await db.query(`INSERT INTO experiment.executions(id,project_id,code_version_id,segment_set_id,configuration,repetition,settings,settings_sha256)
            VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,[randomUUID(),set.project_id,version.id,set.id,configuration,repetition,settings,hash])).rows[0]);
        return created;
      });
    },
    // Antes de começar, o ambiente precisa ser o mesmo que foi congelado.
    async verify(execution) {
      const current=await environment(),frozen=execution.settings;
      assert(current.claudeCodeVersion===frozen.claude_code_version,`Versão do Claude Code mudou: ${frozen.claude_code_version} para ${current.claudeCodeVersion}.`,409);
      assert(current.embedding?.digest===frozen.retrieval.embedding_digest,'Modelo de embeddings mudou desde a configuração.',409);
      assert(sha256(instructionsManifest())===sha256(frozen.instructions) && sha256(schemasManifest())===sha256(frozen.schemas),'Instruções ou esquemas mudaram desde a configuração.',409);
      assert(sha256(frozen)===execution.settings_sha256,'Configuração adulterada.',409);
    },
  };
}
