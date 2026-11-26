import {createHash,randomUUID} from 'node:crypto';
import {assert,text,transaction} from '../../research/shared/errors.js';
import {agreement} from '../metrics/agreement.js';
import {table} from '../metrics/report.js';
import {JUDGEMENT_KINDS} from './kinds.js';
import {shuffle} from './shuffle.js';
import {buildWorkbook,readAnswers} from './workbook.js';

const JUDGE=/^[A-Z][A-Z0-9]{0,9}$/;

// Decisão por maioria das respostas válidas ("não sei julgar" não conta). Com menos de duas respostas válidas, ou
// sem uma combinação de respostas escolhida por mais da metade, o item vai para a discussão.
export function majority(answers,{neutral,primary,decision}) {
  const valid=answers.filter(value=>value!==null && !neutral.includes(value[primary]));
  if(valid.length<2)return null;
  const counts=new Map();
  for(const value of valid) {
    const key=JSON.stringify(decision.map(field=>value[field] ?? null));
    counts.set(key,(counts.get(key) ?? 0)+1);
  }
  const [key,count]=[...counts].sort((a,b)=>b[1]-a[1])[0];
  if(count*2<=valid.length)return null;
  const chosen=JSON.parse(key);
  return {answers:Object.fromEntries(decision.map((field,index)=>[field,chosen[index]])),unanimous:count===answers.length};
}

export function createJudgementService({pool,store}) {
  const rows=async(sql,values,db=pool)=>(await db.query(sql,values)).rows;
  // O que entra em cada tipo de rodada. Todos os itens são julgados, sem amostra; dos casos, vale a versão final.
  const SOURCES={
    findings:executions=>rows('SELECT id,execution_id FROM experiment.findings WHERE execution_id=ANY($1)',[executions]),
    cases:executions=>rows(`SELECT v.id,c.execution_id FROM experiment.case_versions v JOIN experiment.cases c ON c.id=v.case_id WHERE c.execution_id=ANY($1)
      AND v.version=(SELECT max(version) FROM experiment.case_versions w WHERE w.case_id=v.case_id)`,[executions]),
    divergences:executions=>rows(`SELECT d.id,c.execution_id FROM experiment.verdicts d JOIN experiment.test_executions x ON x.id=d.test_execution_id JOIN experiment.unit_tests t ON t.id=x.unit_test_id
      JOIN experiment.cases c ON c.id=t.case_id WHERE c.execution_id=ANY($1) AND d.classification='divergencia' AND c.classification='divergencia'
      AND d.cycle=(SELECT max(e.cycle) FROM experiment.verdicts e JOIN experiment.test_executions y ON y.id=e.test_execution_id JOIN experiment.unit_tests u ON u.id=y.unit_test_id WHERE u.case_id=c.id)`,[executions]),
  };
  const CONTENT={
    findings:ids=>rows('SELECT id,kind,segments,description,justification FROM experiment.findings WHERE id=ANY($1)',[ids]),
    cases:ids=>rows('SELECT id,content FROM experiment.case_versions WHERE id=ANY($1)',[ids]),
    divergences:ids=>rows(`SELECT d.id,d.content,x.result,t.code,v.content AS case_content,c.code AS case_code FROM experiment.verdicts d JOIN experiment.test_executions x ON x.id=d.test_execution_id
      JOIN experiment.unit_tests t ON t.id=x.unit_test_id JOIN experiment.case_versions v ON v.id=t.case_version_id JOIN experiment.cases c ON c.id=t.case_id WHERE d.id=ANY($1)`,[ids]),
  };
  async function load(projectId,roundId) {
    const [round]=await rows('SELECT * FROM experiment.judgement_rounds WHERE id=$1 AND project_id=$2',[roundId,projectId]);
    assert(round,'Rodada de julgamento não encontrada.',404);
    const kind=JUDGEMENT_KINDS[round.kind],items=await rows('SELECT * FROM experiment.judgement_items WHERE round_id=$1 ORDER BY position',[roundId]);
    const judgements=await rows('SELECT j.* FROM experiment.judgements j JOIN experiment.judgement_items i ON i.id=j.item_id WHERE i.round_id=$1',[roundId]);
    const consolidations=await rows('SELECT c.* FROM experiment.consolidations c JOIN experiment.judgement_items i ON i.id=c.item_id WHERE i.round_id=$1',[roundId]);
    return {round,kind,items,judgements,consolidations};
  }
  // Conteúdo mostrado a quem julga: nada identifica a configuração, a repetição ou a execução.
  async function sheet({round,kind,items},judge) {
    const segments=await rows(`SELECT DISTINCT g.internal_id,g.literal_text,g.position FROM experiment.segments g JOIN experiment.executions e ON e.segment_set_id=g.set_id WHERE e.id=ANY($1) ORDER BY g.position`,[round.execution_ids]);
    const content=new Map((await CONTENT[round.kind](items.map(item=>item.source_id))).map(row=>[row.id,row]));
    return {title:kind.title,instructions:kind.instructions,columns:kind.columns(),rows:items.map(item=>({item:item.code,...kind.row(content.get(item.source_id),segments)})),control:{rodada:round.id,avaliador:judge}};
  }
  const answersOf=({round,judgements},item)=>round.judges.map(judge=>judgements.find(value=>value.item_id===item.id && value.judge===judge)?.answers ?? null);
  const decided=(data,item)=>majority(answersOf(data,item),data.kind);
  function summary(data) {
    const {round,kind,items,judgements,consolidations}=data;
    const missing=round.judges.filter(judge=>!judgements.some(value=>value.judge===judge)),complete=missing.length===0;
    // A concordância usa os julgamentos individuais, anteriores à discussão.
    // As categorias do AC1 são as opções da pergunta, sem as que valem como item não julgado.
    const categories=field=>kind.columns().find(column=>column.key===field).options.filter(option=>!kind.neutral.includes(option));
    const measures=complete ? Object.fromEntries(kind.agreement.map(field=>[field,agreement(items.map(item=>answersOf(data,item).map(value=>kind.neutral.includes(value?.[kind.primary]) ? null : value?.[field] ?? null)),categories(field))])) : null;
    const open=complete ? items.filter(item=>!decided(data,item) && !consolidations.some(value=>value.item_id===item.id)) : [];
    return {id:round.id,name:round.name,kind:round.kind,judges:round.judges,parameters:round.parameters,created_at:round.created_at,items:items.length,missing_judges:missing,agreement:measures,to_discuss:open.length,consolidated:consolidations.length,finished:complete && open.length===0};
  }
  return {
    async create(projectId,input) {
      const kind=JUDGEMENT_KINDS[input.kind];assert(kind,'Tipo de rodada desconhecido.',422);
      const name=text(input.name,'Nome',120,true),judges=input.judges ?? [];
      assert(Array.isArray(judges) && judges.length>=2 && judges.length<=10 && judges.every(judge=>JUDGE.test(judge)) && new Set(judges).size===judges.length,'Informe de 2 a 10 avaliadores por sigla, sem repetir (por exemplo, A1, A2 e A3).',422);
      assert(Array.isArray(input.execution_ids) && input.execution_ids.length>0 && new Set(input.execution_ids).size===input.execution_ids.length,'Escolha as execuções.',422);
      const executions=await rows("SELECT id,status FROM experiment.executions WHERE id=ANY($1) AND project_id=$2",[input.execution_ids,projectId]);
      assert(executions.length===input.execution_ids.length,'Execução de outro projeto.',422);assert(executions.every(row=>row.status==='completed'),'Só execuções concluídas são julgadas.',409);
      const population=shuffle(await SOURCES[input.kind](input.execution_ids));
      assert(population.length>0,'Não há itens para julgar nessas execuções.',409);
      const parameters={items:population.length,...(input.kind==='cases' ? {case_version:'final'} : {})};
      const id=randomUUID(),width=Math.max(3,String(population.length).length);
      await transaction(pool,async db=>{
        await db.query('INSERT INTO experiment.judgement_rounds(id,project_id,kind,name,judges,execution_ids,parameters) VALUES($1,$2,$3,$4,$5,$6,$7)',[id,projectId,input.kind,name,judges,input.execution_ids,parameters]);
        for(const [index,source] of population.entries())await db.query('INSERT INTO experiment.judgement_items(id,round_id,code,execution_id,source_id,position) VALUES($1,$2,$3,$4,$5,$6)',
          [randomUUID(),id,`I${String(index+1).padStart(width,'0')}`,source.execution_id,source.id,index+1]);
      });
      return summary(await load(projectId,id));
    },
    async list(projectId){return Promise.all((await rows('SELECT id FROM experiment.judgement_rounds WHERE project_id=$1 ORDER BY created_at DESC',[projectId])).map(async row=>summary(await load(projectId,row.id))));},
    async workbook(projectId,roundId,judge) {
      const data=await load(projectId,roundId);assert(data.round.judges.includes(judge),'Avaliador desconhecido.',404);
      return buildWorkbook(await sheet(data,judge));
    },
    async importAnswers(projectId,roundId,judge,buffer) {
      const data=await load(projectId,roundId);assert(data.round.judges.includes(judge),'Avaliador desconhecido.',404);
      assert(!data.judgements.some(value=>value.judge===judge),'As respostas deste avaliador já foram importadas.',409);
      const answers=await readAnswers(buffer,{...await sheet(data,judge),rules:data.kind.rules}),file=await store.put(buffer,'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      await transaction(pool,async db=>{
        for(const item of data.items)await db.query('INSERT INTO experiment.judgements(item_id,judge,answers,file) VALUES($1,$2,$3,$4)',[item.id,judge,answers.get(item.code),{...file,sha256:createHash('sha256').update(buffer).digest('hex')}]);
      });
      return summary(await load(projectId,roundId));
    },
    // Itens sem maioria. Só aparecem depois que todos entregaram.
    async discussion(projectId,roundId) {
      const data=await load(projectId,roundId),{missing_judges:missing}=summary(data);
      assert(missing.length===0,`Aguardando as respostas de: ${missing.join(', ')}.`,409);
      const {rows:content,columns}=await sheet(data,''),shown=columns.filter(column=>column.kind==='info' && column.key!=='item');
      return data.items.filter(item=>!decided(data,item)).map(item=>({code:item.code,content:shown.map(column=>({label:column.header,value:content.find(row=>row.item===item.code)[column.key] ?? ''})),
        answers:data.round.judges.map((judge,index)=>({judge,...answersOf(data,item)[index]})),decision:data.consolidations.find(value=>value.item_id===item.id) ?? null,
        questions:columns.filter(column=>column.kind==='answer' && column.key!=='justificativa').map(column=>({key:column.key,label:column.header,options:column.options}))}));
    },
    async consolidate(projectId,roundId,code,input) {
      const data=await load(projectId,roundId),{missing_judges:missing}=summary(data),item=data.items.find(value=>value.code===code);
      assert(item,'Item não encontrado.',404);assert(missing.length===0,'Aguardando as respostas de todos os avaliadores.',409);
      assert(!decided(data,item),'Este item já foi decidido pela maioria.',409);
      const justification=text(input.justification,'Justificativa',4000,true),{columns}=await sheet(data,''),questions=columns.filter(column=>column.kind==='answer');
      const answers=Object.fromEntries(questions.map(column=>[column.key,column.key==='justificativa' ? justification : input.answers?.[column.key] || null]));
      const problems=[...questions.filter(column=>column.options && answers[column.key]!==null && !column.options.includes(answers[column.key])).map(column=>`opção inválida em "${column.header}"`),...data.kind.rules(answers)];
      assert(problems.length===0,problems.join('; '),422);
      await pool.query(`INSERT INTO experiment.consolidations(item_id,answers,justification) VALUES($1,$2,$3) ON CONFLICT(item_id) DO UPDATE SET answers=$2,justification=$3,decided_at=now()`,[item.id,answers,justification]);
      return summary(await load(projectId,roundId));
    },
    summary:async(projectId,roundId)=>summary(await load(projectId,roundId)),
    // Resultado com a origem revelada, para as métricas. Só sai com a rodada encerrada, para que a discussão também
    // seja feita sem saber a configuração.
    async results(projectId,roundId) {
      const data=await load(projectId,roundId);
      assert(summary(data).finished,'A origem dos itens só é revelada depois de encerrada a rodada.',409);
      const executions=new Map((await rows(`SELECT e.id,e.configuration,e.repetition,p.name FROM experiment.executions e JOIN research.projects p ON p.id=e.project_id WHERE e.id=ANY($1)`,[data.round.execution_ids])).map(row=>[row.id,row]));
      const fields=data.kind.columns().filter(column=>column.kind==='answer' && column.key!=='justificativa').map(column=>column.key);
      return data.items.map(item=>{
        const execution=executions.get(item.execution_id),majorityDecision=decided(data,item),decision=data.consolidations.find(value=>value.item_id===item.id);
        const final=majorityDecision?.answers ?? decision.answers;
        return {projeto:execution.name,configuracao:execution.configuration,repeticao:execution.repetition,execucao:item.execution_id,item:item.code,origem:item.source_id,
          ...Object.fromEntries(data.round.judges.flatMap((judge,index)=>fields.map(field=>[`${field}_${judge}`,answersOf(data,item)[index]?.[field] ?? '']))),
          decisao:majorityDecision ? (majorityDecision.unanimous ? 'unanimidade' : 'maioria') : 'consolidada',...Object.fromEntries(data.kind.decision.map(field=>[field,final[field] ?? ''])),
          justificativa_da_decisao:decision?.justification ?? ''};
      });
    },
    async csv(projectId,roundId){return table(await this.results(projectId,roundId));},
  };
}
