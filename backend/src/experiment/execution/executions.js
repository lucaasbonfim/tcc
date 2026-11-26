import {randomUUID} from 'node:crypto';
import {assert,transaction} from '../../research/shared/errors.js';

// Só execuções concluídas entram nas tabelas, a menos que sejam pedidas expressamente.
async function choose(pool,belongs,projectId,ids) {
  const chosen=ids?.length ? ids : (await pool.query("SELECT id FROM experiment.executions WHERE project_id=$1 AND status='completed' ORDER BY queue_position",[projectId])).rows.map(row=>row.id);
  for(const id of chosen)await belongs(projectId,id);
  return chosen;
}
export function createExecutionService({pool,settings,queue,report}) {
  const belongs=async(projectId,id)=>{
    const row=(await pool.query('SELECT id FROM experiment.executions WHERE id=$1 AND project_id=$2',[id,projectId])).rows[0];
    assert(row,'Execução não encontrada.',404);
  };
  return {
    async list(projectId) {
      return (await pool.query(`SELECT e.id,e.configuration,e.repetition,e.status,e.status_reason,e.resume_after,e.settings_sha256,e.created_at,e.started_at,e.finished_at,v.commit_sha,s.version AS segment_set_version,
        (SELECT count(*)::int FROM experiment.cases c WHERE c.execution_id=e.id) AS cases,
        (SELECT count(*)::int FROM experiment.cases c WHERE c.execution_id=e.id AND c.status NOT IN ('elaborated','in_review','released','executed','in_correction')) AS finished_cases,
        (SELECT key FROM experiment.execution_steps p WHERE p.execution_id=e.id ORDER BY finished_at DESC LIMIT 1) AS last_step,e.replaces_execution_id,
        (SELECT r.id FROM experiment.executions r WHERE r.replaces_execution_id=e.id) AS replaced_by
        FROM experiment.executions e JOIN research.code_versions v ON v.id=e.code_version_id JOIN experiment.segment_sets s ON s.id=e.segment_set_id
        WHERE e.project_id=$1 ORDER BY e.queue_position DESC`,[projectId])).rows;
    },
    async create(projectId,input) {
      const set=(await pool.query('SELECT id FROM experiment.segment_sets WHERE id=$1 AND project_id=$2',[input.segment_set_id,projectId])).rows[0];
      assert(set,'Conjunto de segmentos não encontrado.',404);
      return (await settings.create(input)).map(({id,configuration,repetition,settings_sha256})=>({id,configuration,repetition,settings_sha256}));
    },
    async detail(projectId,id){await belongs(projectId,id);return report.data(id);},
    async cancel(projectId,id){await belongs(projectId,id);assert(await queue.cancel(id),'A execução já terminou.',409);return {cancelled:true};},
    // Refaz uma execução invalidada ou cancelada com a mesma configuração congelada e o mesmo número de repetição.
    // A original fica preservada e ligada à nova; o ambiente é conferido de novo quando a nova começar.
    async redo(projectId,id) {
      return transaction(pool,async db=>{
        const original=(await db.query('SELECT * FROM experiment.executions WHERE id=$1 AND project_id=$2 FOR UPDATE',[id,projectId])).rows[0];
        assert(original,'Execução não encontrada.',404);
        assert(['invalidated','cancelled'].includes(original.status),'Só uma execução invalidada ou cancelada pode ser refeita.',409);
        assert((await db.query('SELECT 1 FROM experiment.executions WHERE replaces_execution_id=$1',[id])).rows.length===0,'Esta execução já foi refeita.',409);
        const created=(await db.query(`INSERT INTO experiment.executions(id,project_id,code_version_id,segment_set_id,configuration,repetition,settings,settings_sha256,replaces_execution_id)
          SELECT $2,project_id,code_version_id,segment_set_id,configuration,repetition,settings,settings_sha256,id FROM experiment.executions WHERE id=$1
          RETURNING id,configuration,repetition,settings_sha256,replaces_execution_id`,[id,randomUUID()])).rows[0];
        return created;
      }).catch(error=>{
        if(error.code==='23505')throw Object.assign(new Error('Já existe uma execução válida com este número de repetição.'),{statusCode:409});
        throw error;
      });
    },
    async retry(projectId,id){await belongs(projectId,id);assert(await queue.retry(id),'Só uma execução com falha pode ser retomada.',409);return {resumed:true};},
    async table(projectId,name,ids){return report.csv(name,await choose(pool,belongs,projectId,ids));},
    async workbook(projectId,ids){return report.workbook(await choose(pool,belongs,projectId,ids));},
  };
}
