import {randomUUID} from 'node:crypto';
import {assert} from '../../research/shared/errors.js';
import {testClassName} from '../agents/contracts.js';
import {agentInstructions} from '../agents/instructions.js';
import {CallError} from '../claude/agent-calls.js';

export class CancelledExecution extends Error {}

// Quem faz cada papel em cada configuração. O avaliador é sempre o Agente 4, em sessão própria.
export const ROLES=Object.freeze({
  multi_agent:Object.freeze({analyst:'agent1',tester:'agent2',reviewer:'agent3',evaluator:'agent4'}),
  centralized:Object.freeze({analyst:'central',tester:'central',reviewer:'central',evaluator:'agent4'}),
});

// Uma devolução precisa ser compatível com o registro que diz usar.
export function refuseReturn(reason,result) {
  if(reason==='D1')return result.status==='compilation_error' ? null : 'D1 sem erro de compilação no registro';
  if(result.status==='compilation_error')return `${reason} com teste que não compilou`;
  if(reason==='D2')return result.tests.some(test=>test.status==='test_error') ? null : 'D2 sem exceção no registro de execução';
  return result.tests.length>0 ? null : `${reason} sem resultado de execução`;
}

export function createOrchestrator({pool,artifacts,calls,tasks,pauses,settings,indexes,search,executor,instructionsOf=agentInstructions}) {
  async function load(executionId) {
    const execution=(await pool.query('SELECT * FROM experiment.executions WHERE id=$1',[executionId])).rows[0];
    assert(execution,'Execução não encontrada.',404);
    const segments=(await pool.query('SELECT * FROM experiment.segments WHERE set_id=$1 ORDER BY position',[execution.segment_set_id])).rows;
    const rules=(await pool.query(`SELECT r.code,r.statement,array_agg(g.internal_id ORDER BY g.position) AS segments FROM experiment.rules r
      JOIN experiment.rule_segments l ON l.rule_id=r.id JOIN experiment.segments g ON g.id=l.segment_id WHERE r.set_id=$1 GROUP BY r.id ORDER BY r.position`,[execution.segment_set_id])).rows;
    const version=(await pool.query('SELECT repository_url,commit_sha FROM research.code_versions WHERE id=$1',[execution.code_version_id])).rows[0];
    return {execution,segments,rules,version};
  }

  function conductor({execution,segments,rules,version},signal) {
    const {id}=execution,{review_rounds:maxRounds,correction_cycles:maxCycles,effort,retrieval}=execution.settings,sessions=new Map();
    const sessionOf=async role=>{
      const agent=ROLES[execution.configuration][role];
      if(!sessions.has(agent))sessions.set(agent,await calls.openSession(id,agent,{instructions:instructionsOf(agent),effort}));
      return sessions.get(agent);
    };
    const ask=async(role,task,input)=>{
      const session=await sessionOf(role);
      return pauses.run(id,()=>tasks[task](session,input,{signal}),{signal});
    };
    const step=async(key,work)=>{
      signal?.throwIfAborted();
      const {status}=(await pool.query('SELECT status FROM experiment.executions WHERE id=$1',[id])).rows[0];
      if(status!=='running')throw new CancelledExecution(`Execução ${status}.`);
      return artifacts.step(id,key,work);
    };
    const summary=answer=>({outcome:answer.outcome,call_id:answer.call_id,format_corrections:answer.format_corrections,...(answer.errors ? {errors:answer.errors} : {}),...(answer.failure ? {failure:answer.failure} : {})});
    // Saída inválida depois das correções, ou impedimento: os casos pedidos são encerrados com esse registro.
    const closeInvalid=(cases,answer)=>async db=>{
      const status=answer.outcome==='structural_failure' ? 'structural_failure' : 'impediment';
      for(const item of cases)await artifacts.setStatus(db,item.id,status,{reason:(answer.errors ?? [answer.failure]).join('; ').slice(0,2000)});
    };
    // Passo com uma chamada sobre os casos em determinado estado; sem casos, fica registrado sem chamada.
    const caseStep=(key,rule,status,work)=>step(key,async()=>{
      const cases=await artifacts.cases(id,rule.code,[status]);
      if(cases.length===0)return {detail:{cases:0}};
      const {answer,persist}=await work(cases);
      return {detail:{cases:cases.length,...summary(answer)},persist:answer.outcome==='valid' ? persist : closeInvalid(cases,answer)};
    });
    const pending=async(rule,status)=>(await artifacts.cases(id,rule.code,[status])).length>0;

    async function prepare() {
      return step('environment',async()=>{
        const [requirements,code]=[await indexes.requirements(execution.segment_set_id),await indexes.code(execution.code_version_id)];
        const image=await executor.prepareImage({repositoryUrl:version.repository_url,commitSha:version.commit_sha},{signal});
        return {detail:{requirements_index:requirements.id,code_index:code.id,image_id:image.image_id,image_identity:image.identity ?? null}};
      });
    }
    async function analyze() {
      await step('analysis',async()=>{
        const answer=await ask('analyst','analyze',{segments});
        return {detail:summary(answer),persist:answer.outcome==='valid' ? db=>artifacts.saveFindings(db,id,answer.call_id,answer.output) : undefined};
      });
      await step('cases',async()=>{
        const answer=await ask('analyst','elaborate',{segments,rules});
        return {detail:summary(answer),persist:answer.outcome==='valid' ? db=>artifacts.saveCases(db,id,answer.call_id,rules.map(rule=>rule.code),answer.output) : undefined};
      });
    }
    // Contexto da regra: seus próprios segmentos e o que a busca recuperar. É o mesmo em todas as tarefas dela.
    async function contextOf(rule,environment) {
      const detail=await step(`context:${rule.code}`,async()=>{
        const own=segments.filter(segment=>rule.segments.includes(segment.internal_id)),cases=await artifacts.cases(id,rule.code);
        const query=[...own.map(segment=>segment.literal_text),...cases.map(item=>`${item.content.titulo}. ${item.content.resultado_esperado}`)].join('\n');
        const requirements=await search({executionId:id,indexId:environment.requirements_index,task:`context:${rule.code}`,query,limit:retrieval.requirements});
        const code=await search({executionId:id,indexId:environment.code_index,task:`context:${rule.code}`,query,limit:retrieval.code});
        return {detail:{segments:[...new Set([...rule.segments,...requirements.units.map(unit=>unit.key)])],code:code.units.map(unit=>unit.key),retrievals:[requirements.retrieval_id,code.retrieval_id]}};
      });
      const units=(await pool.query('SELECT key,path,symbol,kind,content FROM experiment.retrieval_units WHERE index_id=$1 AND key=ANY($2)',[environment.code_index,detail.code])).rows;
      const retrieved=detail.code.map(key=>units.find(unit=>unit.key===key));
      return {segments:segments.filter(segment=>detail.segments.includes(segment.internal_id)),code:[...retrieved,...await enclosing(environment,retrieved)]};
    }
    // Um método recuperado sozinho não basta para escrever um teste que compile: entram também a classe dele
    // (declaração, campos e dependências) e os construtores, quando não vieram na recuperação.
    async function enclosing(environment,retrieved) {
      const owners=[...new Set(retrieved.filter(unit=>unit.kind==='method').map(unit=>`${unit.path}#${unit.symbol.replace(/\(\d+\)$/,'').split('.').slice(0,-1).join('.')}`))];
      if(!owners.length)return [];
      const constructors=owners.map(owner=>`${owner}.${owner.split('#')[1].split('.').pop()}%`);
      const have=new Set(retrieved.map(unit=>unit.key));
      return (await pool.query(`SELECT key,path,symbol,kind,content FROM experiment.retrieval_units WHERE index_id=$1 AND (key=ANY($2) OR (kind='method' AND key LIKE ANY($3)))
        ORDER BY key`,[environment.code_index,owners,constructors])).rows.filter(unit=>!have.has(unit.key));
    }

    const buildTests=(rule,context)=>caseStep(`tests:${rule.code}`,rule,'elaborated',async cases=>{
      const answer=await ask('tester','buildTests',{cases,...context});
      return {answer,persist:db=>artifacts.saveTests(db,cases,answer.call_id,answer.output.testes,{cycle:0,round:0,withoutTest:'no_test'})};
    });
    async function review(rule,context,cycle) {
      for(let round=0;round<=maxRounds;round++) {
        await caseStep(`review:${rule.code}:c${cycle}:r${round}`,rule,'in_review',async cases=>{
          const tests=await artifacts.latestTests(cases.map(item=>item.id)),answer=await ask('reviewer','review',{cases,tests,...context});
          return {answer,persist:async db=>{
            await artifacts.saveReviews(db,tests,answer.call_id,answer.output.revisoes,{cycle,round});
            for(const output of answer.output.revisoes) {
              const item=cases.find(value=>value.code===output.codigo_caso);
              if(output.decisao==='liberado')await artifacts.setStatus(db,item.id,'released');
              else if(round===maxRounds)await artifacts.setStatus(db,item.id,'withheld',{reason:'Limite de rodadas de revisão atingido.'});
            }
          }};
        });
        if(round===maxRounds || !await pending(rule,'in_review'))return;
        await caseStep(`fix:${rule.code}:c${cycle}:r${round+1}`,rule,'in_review',async cases=>{
          const tests=await artifacts.latestTests(cases.map(item=>item.id)),problems=await artifacts.reviewProblems(tests.map(test=>test.id));
          const requests=problems.map(item=>({codigo_caso:item.case_code,origem:'revisao',problemas:item.problems}));
          const answer=await ask('tester','fixTests',{cases,tests,requests,...context});
          return {answer,persist:db=>artifacts.saveTests(db,cases,answer.call_id,answer.output.testes,{cycle,round:round+1,withoutTest:'withheld'})};
        });
      }
    }
    async function execute(rule,environment,cycle) {
      const cases=await artifacts.cases(id,rule.code,['released']);
      for(const test of await artifacts.latestTests(cases.map(item=>item.id)))await step(`execute:${test.id}`,async()=>{
        const jobId=randomUUID(),className=`${test.package ? `${test.package}.` : ''}${testClassName(test.case_code)}`;
        const result=await pauses.run(id,async()=>{
          try{return await executor.runTest({jobId:randomUUID(),imageId:environment.image_id,className,code:test.code,limits:execution.settings.executor_limits ?? undefined},{signal});}
          catch(error){throw error.statusCode===503 ? new CallError('service_failure','executor_unavailable') : error;}
        },{signal});
        return {detail:{status:result.status},persist:db=>artifacts.saveTestExecution(db,jobId,test,cycle,result)};
      });
    }
    const evaluate=(rule,context,cycle)=>caseStep(`evaluate:${rule.code}:c${cycle}`,rule,'executed',async cases=>{
      const tests=await artifacts.latestTests(cases.map(item=>item.id)),executions=await artifacts.executionsOf(tests.map(test=>test.id));
      const answer=await ask('evaluator','evaluate',{cases,tests,executions,...context});
      return {answer,persist:async db=>{
        for(const output of answer.output.avaliacoes) {
          const item=cases.find(value=>value.code===output.codigo_caso),made=executions.find(value=>value.case_code===output.codigo_caso);
          const verdictId=await artifacts.saveVerdict(db,made.id,answer.call_id,cycle,output),classification=output.classificacao;
          if(cycle>0)await artifacts.resolveReturn(db,item.id,cycle,classification!=='erro_do_teste');
          if(classification!=='erro_do_teste'){await artifacts.setStatus(db,item.id,'closed',{classification});continue;}
          const refusal=refuseReturn(output.devolucao.motivo,made.result) ?? (cycle>=maxCycles ? 'limite de ciclos atingido' : null);
          await artifacts.saveReturn(db,item.id,verdictId,cycle+1,output.devolucao,refusal);
          if(refusal===null)await artifacts.setStatus(db,item.id,'in_correction',{classification});
          else await artifacts.setStatus(db,item.id,cycle>=maxCycles ? 'open_at_limit' : 'return_refused',{classification,reason:refusal});
        }
      }};
    });
    async function correct(rule,context,cycle) {
      await caseStep(`returns:${rule.code}:c${cycle}`,rule,'in_correction',async cases=>{
        const returns=await artifacts.returnsOf(cases.map(item=>item.id),cycle);
        const requests=returns.map(item=>({codigo_caso:item.case_code,motivo:item.reason,evidencias:item.evidence,segmento:item.verdict.segmento,trecho_do_requisito:item.verdict.trecho_requisito,
          registro:item.verdict.registro,trecho_do_registro:item.verdict.trecho_log}));
        const answer=await ask('analyst','answerReturns',{cases,requests,segments:context.segments});
        return {answer,persist:async db=>{
          for(const output of answer.output.respostas) {
            const item=cases.find(value=>value.code===output.codigo_caso);
            await artifacts.saveAnswer(db,item.id,cycle,answer.call_id,output);
            if(output.acao==='nao_resolvido'){await artifacts.setStatus(db,item.id,'unresolved',{reason:output.orientacao ?? 'Sem solução com os requisitos recebidos.'});await artifacts.resolveReturn(db,item.id,cycle,false);}
            else if(output.acao==='corrigir_caso')await artifacts.saveCaseVersion(db,item.id,answer.call_id,cycle,output.caso,output.fundamento);
          }
        }};
      });
      await caseStep(`fix-return:${rule.code}:c${cycle}`,rule,'in_correction',async cases=>{
        const ids=cases.map(item=>item.id),tests=await artifacts.latestTests(ids),returns=await artifacts.returnsOf(ids,cycle);
        const requests=returns.map(item=>({codigo_caso:item.case_code,origem:'devolucao',motivo:item.reason,caso_corrigido:item.answer==='corrigir_caso',orientacao:item.guidance}));
        const answer=await ask('tester','fixTests',{cases,tests,requests,...context});
        return {answer,persist:db=>artifacts.saveTests(db,cases,answer.call_id,answer.output.testes,{cycle,round:0,withoutTest:'unresolved'})};
      });
    }
    return async()=>{
      const environment=await prepare();
      await analyze();
      for(const rule of rules) {
        if(!(await artifacts.cases(id,rule.code)).length)continue;
        const context=await contextOf(rule,environment);
        await buildTests(rule,context);
        for(let cycle=0;;cycle++) {
          await review(rule,context,cycle);
          await execute(rule,environment,cycle);
          await evaluate(rule,context,cycle);
          if(cycle>=maxCycles || !await pending(rule,'in_correction'))break;
          await correct(rule,context,cycle+1);
        }
      }
    };
  }

  return async function run(executionId,{signal}={}) {
    const context=await load(executionId);
    await settings.verify(context.execution);
    const claimed=await pool.query("UPDATE experiment.executions SET status='running',started_at=COALESCE(started_at,now()) WHERE id=$1 AND status IN ('pending','running') RETURNING id",[executionId]);
    assert(claimed.rows.length===1,'A execução não pode ser iniciada neste estado.',409);
    try {
      await conductor(context,signal)();
      await pool.query("UPDATE experiment.executions SET status='completed',finished_at=now() WHERE id=$1 AND status='running'",[executionId]);
    }catch(error) {
      if(error instanceof CancelledExecution || signal?.aborted)throw error;
      await pool.query("UPDATE experiment.executions SET status='failed',status_reason=$2,finished_at=now() WHERE id=$1 AND status='running'",[executionId,String(error.message).slice(0,1000)]);
      throw error;
    }
  };
}
