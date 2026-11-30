import {randomUUID} from 'node:crypto';
import {transaction} from '../../research/shared/errors.js';

export const OPEN_STATUSES=Object.freeze(['elaborated','in_review','released','executed','in_correction']);

// Leitura e gravação dos artefatos de uma execução. As funções de gravação recebem a transação do passo.
export function createArtifacts({pool}) {
  const rows=async(sql,values,db=pool)=>(await db.query(sql,values)).rows;
  const api={
    // Executa um passo uma única vez. `work` devolve o detalhe e, se houver, a gravação dos artefatos.
    async step(executionId,key,work) {
      const [done]=await rows('SELECT detail FROM experiment.execution_steps WHERE execution_id=$1 AND key=$2',[executionId,key]);
      if(done)return done.detail;
      const started=new Date(),{detail={},persist}=await work();
      await transaction(pool,async db=>{
        await db.query('INSERT INTO experiment.execution_steps(execution_id,key,detail,started_at) VALUES($1,$2,$3,$4)',[executionId,key,JSON.stringify(detail),started]);
        await persist?.(db);
      });
      return detail;
    },
    async saveFindings(db,executionId,callId,{apontamentos,duvidas}) {
      for(const [index,item] of apontamentos.entries())
        await db.query('INSERT INTO experiment.findings(id,execution_id,call_id,position,kind,segments,description,justification) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',
          [randomUUID(),executionId,callId,index+1,item.tipo,item.segmentos,item.descricao,item.justificativa]);
      await api.saveDoubts(db,executionId,callId,duvidas);
    },
    async saveDoubts(db,executionId,callId,doubts) {
      for(const item of doubts)await db.query('INSERT INTO experiment.doubts(id,execution_id,call_id,segments,description) VALUES($1,$2,$3,$4,$5)',[randomUUID(),executionId,callId,item.segmentos,item.duvida]);
    },
    async saveCases(db,executionId,callId,ruleCodes,{casos,duvidas}) {
      const counts=new Map();
      const ordered=[...casos].sort((a,b)=>ruleCodes.indexOf(a.id_regra)-ruleCodes.indexOf(b.id_regra));
      for(const [index,{id_regra,...content}] of ordered.entries()) {
        const number=(counts.get(id_regra) ?? 0)+1,id=randomUUID();counts.set(id_regra,number);
        await db.query('INSERT INTO experiment.cases(id,execution_id,code,rule_code,position,status,status_reason) VALUES($1,$2,$3,$4,$5,$6,$7)',
          [id,executionId,`${id_regra}-C${String(number).padStart(2,'0')}`,id_regra,index+1,content.automatizavel ? 'elaborated' : 'not_automatable',content.automatizavel ? null : content.automatizacao_justificativa]);
        await db.query('INSERT INTO experiment.case_versions(id,case_id,version,content,call_id,cycle) VALUES($1,$2,1,$3,$4,0)',[randomUUID(),id,content,callId]);
      }
      await api.saveDoubts(db,executionId,callId,duvidas);
    },
    async saveCaseVersion(db,caseId,callId,cycle,content,foundation) {
      await db.query(`INSERT INTO experiment.case_versions(id,case_id,version,content,call_id,cycle,foundation)
        SELECT $1,$2,max(version)+1,$3,$4,$5,$6 FROM experiment.case_versions WHERE case_id=$2`,[randomUUID(),caseId,content,callId,cycle,foundation]);
    },
    async setStatus(db,caseId,status,{reason=null,classification}={}) {
      await db.query('UPDATE experiment.cases SET status=$2,status_reason=$3,classification=COALESCE($4,classification) WHERE id=$1',[caseId,status,reason,classification ?? null]);
    },
    // Grava os testes devolvidos pela chamada; um impedimento encerra o caso sem teste.
    async saveTests(db,cases,callId,outputs,{cycle,round,withoutTest}) {
      for(const output of outputs) {
        const item=cases.find(value=>value.code===output.codigo_caso);
        if(output.codigo===null){await api.setStatus(db,item.id,withoutTest,{reason:output.impedimento});continue;}
        await db.query(`INSERT INTO experiment.unit_tests(id,case_id,case_version_id,version,cycle,round,package,code,call_id)
          SELECT $1,$2,$3,COALESCE(max(version),0)+1,$4,$5,$6,$7,$8 FROM experiment.unit_tests WHERE case_id=$2`,
        [randomUUID(),item.id,item.version_id,cycle,round,output.pacote,output.codigo,callId]);
        await api.setStatus(db,item.id,'in_review');
      }
    },
    async saveReviews(db,tests,callId,outputs,{cycle,round}) {
      for(const output of outputs)
        await db.query('INSERT INTO experiment.reviews(id,unit_test_id,cycle,round,decision,problems,call_id) VALUES($1,$2,$3,$4,$5,$6,$7)',
          [randomUUID(),tests.find(test=>test.case_code===output.codigo_caso).id,cycle,round,output.decisao,JSON.stringify(output.problemas),callId]);
    },
    async saveTestExecution(db,id,test,cycle,result) {
      await db.query('INSERT INTO experiment.test_executions(id,unit_test_id,cycle,status,result,duration_ms) VALUES($1,$2,$3,$4,$5,$6)',
        [id,test.id,cycle,result.status,JSON.stringify(result),result.duration_ms ?? 0]);
      await api.setStatus(db,test.case_id,'executed');
    },
    async saveVerdict(db,testExecutionId,callId,cycle,output) {
      const id=randomUUID();
      await db.query('INSERT INTO experiment.verdicts(id,test_execution_id,cycle,classification,content,call_id) VALUES($1,$2,$3,$4,$5,$6)',[id,testExecutionId,cycle,output.classificacao,output,callId]);
      return id;
    },
    async saveReturn(db,caseId,verdictId,cycle,{motivo,evidencias},refusal) {
      await db.query('INSERT INTO experiment.returns(id,case_id,verdict_id,cycle,reason,evidence,accepted,refusal) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',
        [randomUUID(),caseId,verdictId,cycle,motivo,JSON.stringify(evidencias),refusal===null,refusal]);
    },
    async saveAnswer(db,caseId,cycle,callId,{acao,orientacao}) {
      await db.query('UPDATE experiment.returns SET answer=$3,guidance=$4,answer_call_id=$5 WHERE case_id=$1 AND cycle=$2',[caseId,cycle,acao,orientacao,callId]);
    },
    async resolveReturn(db,caseId,cycle,resolved) {
      await db.query('UPDATE experiment.returns SET resolved=$3 WHERE case_id=$1 AND cycle=$2 AND accepted',[caseId,cycle,resolved]);
    },

    // Casos com a versão mais recente do conteúdo.
    cases:(executionId,ruleCode,statuses)=>rows(`SELECT c.*,v.id AS version_id,v.version,v.content FROM experiment.cases c
      JOIN LATERAL (SELECT * FROM experiment.case_versions WHERE case_id=c.id ORDER BY version DESC LIMIT 1) v ON true
      WHERE c.execution_id=$1 AND ($2::text IS NULL OR c.rule_code=$2) AND ($3::text[] IS NULL OR c.status=ANY($3)) ORDER BY c.position`,[executionId,ruleCode ?? null,statuses ?? null]),
    latestTests:caseIds=>rows(`SELECT DISTINCT ON (t.case_id) t.*,c.code AS case_code FROM experiment.unit_tests t JOIN experiment.cases c ON c.id=t.case_id
      WHERE t.case_id=ANY($1) ORDER BY t.case_id,t.version DESC`,[caseIds]),
    reviewsOf:testIds=>rows('SELECT * FROM experiment.reviews WHERE unit_test_id=ANY($1)',[testIds]),
    executionsOf:testIds=>rows(`SELECT e.*,c.code AS case_code,c.id AS case_id FROM experiment.test_executions e JOIN experiment.unit_tests t ON t.id=e.unit_test_id
      JOIN experiment.cases c ON c.id=t.case_id WHERE e.unit_test_id=ANY($1) ORDER BY c.position`,[testIds]),
    returnsOf:(caseIds,cycle)=>rows(`SELECT r.*,c.code AS case_code,v.content AS verdict FROM experiment.returns r JOIN experiment.cases c ON c.id=r.case_id
      JOIN experiment.verdicts v ON v.id=r.verdict_id WHERE r.case_id=ANY($1) AND r.cycle=$2 AND r.accepted ORDER BY c.position`,[caseIds,cycle]),
    reviewProblems:testIds=>rows(`SELECT r.problems,c.code AS case_code FROM experiment.reviews r JOIN experiment.unit_tests t ON t.id=r.unit_test_id
      JOIN experiment.cases c ON c.id=t.case_id WHERE r.unit_test_id=ANY($1) AND r.decision='devolvido' ORDER BY c.position`,[testIds]),
  };
  return api;
}
