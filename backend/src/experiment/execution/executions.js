import {assert} from '../../research/shared/errors.js';

export function createExecutionService({pool,settings,queue,report}) {
  const belongs=async(projectId,id)=>{
    const row=(await pool.query('SELECT id FROM experiment.executions WHERE id=$1 AND project_id=$2',[id,projectId])).rows[0];
    assert(row,'Execução não encontrada.',404);
  };
  return {
    async list(projectId) {
      return (await pool.query(`SELECT e.id,e.configuration,e.system_version,e.repetition,e.status,e.status_reason,e.resume_after,e.settings_sha256,e.created_at,e.started_at,e.finished_at,v.commit_sha,s.version AS segment_set_version,
        (SELECT count(*)::int FROM experiment.cases c WHERE c.execution_id=e.id) AS cases,
        (SELECT count(*)::int FROM experiment.cases c WHERE c.execution_id=e.id AND c.status NOT IN ('elaborated','in_review','released','executed','in_correction')) AS finished_cases,
        (SELECT key FROM experiment.execution_steps p WHERE p.execution_id=e.id ORDER BY finished_at DESC LIMIT 1) AS last_step
        FROM experiment.executions e JOIN research.code_versions v ON v.id=e.code_version_id JOIN experiment.segment_sets s ON s.id=e.segment_set_id
        WHERE e.project_id=$1 ORDER BY e.created_at DESC,e.repetition,e.configuration`,[projectId])).rows;
    },
    async create(projectId,input) {
      const set=(await pool.query('SELECT id FROM experiment.segment_sets WHERE id=$1 AND project_id=$2',[input.segment_set_id,projectId])).rows[0];
      assert(set,'Conjunto de segmentos não encontrado.',404);
      return (await settings.create(input)).map(({id,configuration,repetition,settings_sha256})=>({id,configuration,repetition,settings_sha256}));
    },
    async detail(projectId,id){await belongs(projectId,id);return report.data(id);},
    async cancel(projectId,id){await belongs(projectId,id);assert(await queue.cancel(id),'A execução já terminou.',409);return {cancelled:true};},
    async retry(projectId,id){await belongs(projectId,id);assert(await queue.retry(id),'Só uma execução com falha pode ser retomada.',409);return {resumed:true};},
    // Só execuções concluídas entram nas tabelas, a menos que uma seja pedida expressamente.
    async table(projectId,name,ids) {
      const chosen=ids?.length ? ids : (await pool.query("SELECT id FROM experiment.executions WHERE project_id=$1 AND status='completed' ORDER BY created_at,repetition,configuration",[projectId])).rows.map(row=>row.id);
      for(const id of chosen)await belongs(projectId,id);
      return report.csv(name,chosen);
    },
  };
}
