import ExcelJS from 'exceljs';
import {assert} from '../../research/shared/errors.js';
import {csvCell} from '../../research/shared/csv.js';
import {testClassName} from '../agents/contracts.js';
import {consumption} from './consumption.js';
import {processingTime} from './time.js';

const NONE='';
export const table=rows=>{
  const header=Object.keys(rows[0] ?? {});
  return `﻿${[header,...rows.map(row=>header.map(key=>row[key]))].map(row=>row.map(value=>csvCell(Array.isArray(value) ? value.join(' ') : value ?? NONE)).join(',')).join('\r\n')}`;
};

export function createReport({pool}) {
  const rows=async(sql,id)=>(await pool.query(sql,[id])).rows;
  async function data(executionId) {
    const execution=(await rows(`SELECT e.*,(SELECT r.id FROM experiment.executions r WHERE r.replaces_execution_id=e.id) AS replaced_by,p.name AS project_name,v.commit_sha,s.version AS segment_set_version,s.content_sha256 AS segment_set_sha256 FROM experiment.executions e
      JOIN research.projects p ON p.id=e.project_id JOIN research.code_versions v ON v.id=e.code_version_id JOIN experiment.segment_sets s ON s.id=e.segment_set_id WHERE e.id=$1`,executionId))[0];
    assert(execution,'Execução não encontrada.',404);
    const [steps,pauses,calls,findings,doubts,rules,cases,versions,tests,reviews,runs,verdicts,returns,retrievals]=await Promise.all([
      rows('SELECT * FROM experiment.execution_steps WHERE execution_id=$1 ORDER BY started_at',executionId),
      rows('SELECT * FROM experiment.execution_pauses WHERE execution_id=$1 ORDER BY started_at',executionId),
      rows('SELECT c.*,s.agent FROM experiment.agent_calls c JOIN experiment.agent_sessions s ON s.id=c.session_id WHERE s.execution_id=$1 ORDER BY c.started_at',executionId),
      rows('SELECT * FROM experiment.findings WHERE execution_id=$1 ORDER BY position',executionId),
      rows('SELECT * FROM experiment.doubts WHERE execution_id=$1',executionId),
      rows(`SELECT r.code,r.statement,array_agg(g.internal_id ORDER BY g.position) AS segments FROM experiment.executions e JOIN experiment.rules r ON r.set_id=e.segment_set_id
        JOIN experiment.rule_segments l ON l.rule_id=r.id JOIN experiment.segments g ON g.id=l.segment_id WHERE e.id=$1 GROUP BY r.id ORDER BY r.position`,executionId),
      rows('SELECT * FROM experiment.cases WHERE execution_id=$1 ORDER BY position',executionId),
      rows('SELECT v.* FROM experiment.case_versions v JOIN experiment.cases c ON c.id=v.case_id WHERE c.execution_id=$1 ORDER BY c.position,v.version',executionId),
      rows('SELECT t.* FROM experiment.unit_tests t JOIN experiment.cases c ON c.id=t.case_id WHERE c.execution_id=$1 ORDER BY c.position,t.version',executionId),
      rows('SELECT w.* FROM experiment.reviews w JOIN experiment.unit_tests t ON t.id=w.unit_test_id JOIN experiment.cases c ON c.id=t.case_id WHERE c.execution_id=$1',executionId),
      rows('SELECT x.* FROM experiment.test_executions x JOIN experiment.unit_tests t ON t.id=x.unit_test_id JOIN experiment.cases c ON c.id=t.case_id WHERE c.execution_id=$1',executionId),
      rows('SELECT d.* FROM experiment.verdicts d JOIN experiment.test_executions x ON x.id=d.test_execution_id JOIN experiment.unit_tests t ON t.id=x.unit_test_id JOIN experiment.cases c ON c.id=t.case_id WHERE c.execution_id=$1',executionId),
      rows('SELECT r.* FROM experiment.returns r JOIN experiment.cases c ON c.id=r.case_id WHERE c.execution_id=$1 ORDER BY c.position,r.cycle',executionId),
      rows('SELECT id,index_id,task,query,parameters,results,elapsed_ms,created_at FROM experiment.retrievals WHERE execution_id=$1 ORDER BY created_at',executionId)]);
    return {execution,steps,pauses,calls,findings,doubts,rules,cases,versions,tests,reviews,runs,verdicts,returns,retrievals,
      time:processingTime({execution,steps,pauses,calls}),consumption:consumption(calls,{model:execution.settings.model ?? 'claude-sonnet-5-5'})};
  }

  const identity=({execution})=>({projeto:execution.project_name,configuracao:execution.configuration,repeticao:execution.repetition,execucao:execution.id});
  // Uma linha por versão de teste. Regras sem caso e casos sem teste também aparecem.
  function matrix(report) {
    return report.rules.flatMap(rule=>{
      const cases=report.cases.filter(item=>item.rule_code===rule.code),base={...identity(report),regra:rule.code,segmentos_da_regra:rule.segments};
      if(cases.length===0)return [row(base,{},{},{},{},{},{})];
      return cases.flatMap(item=>{
        const tests=report.tests.filter(test=>test.case_id===item.id);
        if(tests.length===0)return [row(base,item,report.versions.filter(version=>version.case_id===item.id).at(-1),{},{},{},{})];
        return tests.map(test=>{
          const review=report.reviews.find(value=>value.unit_test_id===test.id),run=report.runs.find(value=>value.unit_test_id===test.id);
          const verdict=run && report.verdicts.find(value=>value.test_execution_id===run.id),back=verdict && report.returns.find(value=>value.verdict_id===verdict.id);
          return row(base,item,report.versions.find(version=>version.id===test.case_version_id),test,review ?? {},{run,verdict},back ?? {});
        });
      });
    });
  }
  function row(base,item,version,test,review,{run,verdict},back) {
    return {...base,caso:item.code,versao_caso:version?.version,segmentos_do_caso:version?.content?.segmentos ?? [],teste:test.id ? testClassName(item.code) : NONE,versao_teste:test.version,ciclo:test.cycle,rodada:test.round,
      revisao:review.decision,execucao_do_teste:run?.id,situacao_execucao:run?.status,classificacao:verdict?.classification,segmento_do_parecer:verdict?.content?.segmento,devolucao:back.reason,devolucao_aceita:back.accepted,
      resposta_devolucao:back.answer,situacao_final:item.status};
  }
  // Categoria da QP3, conforme a Seção 4.9 do texto. A execução é concluída quando o caso termina encerrado pelo avaliador
  // com a última versão do teste executada (resultado avaliável, aprovado ou não) e sem erro de ambiente. Concluída com uma
  // única versão do teste é primeira tentativa; com mais de uma, houve correção antes ou depois da primeira execução.
  // Retido, devolução recusada, não resolvido, aberto no limite e o teste que não compila por falta da funcionalidade
  // ficam sem execução concluída (o último é marcado à parte, por ser evidência de divergência). Casos sem teste ficam sem categoria.
  const category=(item,tests,ordered)=>{
    if(tests.length===0)return NONE;
    const last=tests.reduce((a,b)=>a.version>b.version ? a : b),run=ordered.find(value=>value.unit_test_id===last.id);
    const concluded=item.status==='closed' && run?.status==='executed' && item.classification!=='erro_de_ambiente';
    if(!concluded)return 'sem_execucao_concluida';
    return tests.length===1 ? 'primeira_tentativa' : 'apos_correcoes';
  };
  function testRows(report) {
    return report.cases.map(item=>{
      const tests=report.tests.filter(test=>test.case_id===item.id),runs=report.runs.filter(run=>tests.some(test=>test.id===run.unit_test_id));
      const ordered=runs.map(run=>({...run,test:tests.find(test=>test.id===run.unit_test_id)})).sort((a,b)=>a.test.version-b.test.version);
      const back=report.returns.filter(value=>value.case_id===item.id),accepted=back.filter(value=>value.accepted);
      return {...identity(report),caso:item.code,regra:item.rule_code,testes_produzidos:tests.length,rodadas_antes_da_primeira_execucao:ordered[0]?.test.round ?? NONE,
        rodadas_totais:tests.filter(test=>test.round>0).length,ciclos_posteriores:Math.max(0,...tests.map(test=>test.cycle)),execucoes:ordered.length,primeira_execucao:ordered[0]?.status,ultima_execucao:ordered.at(-1)?.status,
        devolucoes_aceitas:accepted.length,devolucoes_recusadas:back.length-accepted.length,motivos:back.map(value=>value.reason),situacao_final:item.status,motivo_final:item.status_reason,classificacao_final:item.classification,
        categoria_qp3:category(item,tests,ordered),funcionalidade_ausente:item.classification==='divergencia' && ordered.at(-1)?.status==='compilation_error'};
    });
  }
  const tables={
    matriz:matrix,
    qp1_apontamentos:report=>report.findings.map(item=>({...identity(report),apontamento:item.position,tipo:item.kind,segmentos:item.segments,descricao:item.description,justificativa:item.justification})),
    qp2_casos:report=>report.versions.map(version=>{
      const item=report.cases.find(value=>value.id===version.case_id),{content}=version,last=Math.max(...report.versions.filter(value=>value.case_id===item.id).map(value=>value.version));
      return {...identity(report),caso:item.code,regra:item.rule_code,versao:version.version,inicial:version.version===1,final:version.version===last,segmentos:content.segmentos,titulo:content.titulo,pre_condicoes:content.pre_condicoes,
        dados_entrada:content.dados_entrada,passos:content.passos,resultado_esperado:content.resultado_esperado,tipo_cenario:content.tipo_cenario,tecnica:content.tecnica,tecnica_justificativa:content.tecnica_justificativa,
        automatizavel:content.automatizavel,situacao_final:item.status};
    }),
    qp3_testes:testRows,
    qp4_classificacoes:report=>report.verdicts.map(verdict=>{
      const run=report.runs.find(value=>value.id===verdict.test_execution_id),test=report.tests.find(value=>value.id===run.unit_test_id),item=report.cases.find(value=>value.id===test.case_id);
      return {...identity(report),caso:item.code,regra:item.rule_code,ciclo:verdict.cycle,versao_teste:test.version,situacao_execucao:run.status,classificacao:verdict.classification,segmento:verdict.content.segmento,
        trecho_requisito:verdict.content.trecho_requisito,registro:verdict.content.registro,trecho_log:verdict.content.trecho_log,justificativa:verdict.content.justificativa,elementos_ausentes:verdict.content.elementos_ausentes,
        final:item.classification===verdict.classification && verdict.cycle===Math.max(...report.verdicts.filter(value=>report.tests.find(t=>t.id===report.runs.find(x=>x.id===value.test_execution_id).unit_test_id).case_id===item.id).map(value=>value.cycle))};
    }),
    qp5_tempo:report=>[{...identity(report),processamento_ms:report.time.processing_ms,preparacao_ms:report.time.preparation_ms,chamadas_ao_modelo_ms:report.time.model_calls_ms,espera_por_falha_ms:report.time.service_retry_wait_ms,
      pausas_por_limite:report.time.pauses.usage_limit.count,pausas_por_limite_ms:report.time.pauses.usage_limit.duration_ms,pausas_por_falha:report.time.pauses.service_failure.count,pausas_por_falha_ms:report.time.pauses.service_failure.duration_ms,
      ...Object.fromEntries(['analise','casos','recuperacao','testes_unitarios','revisao','execucao_dos_testes','avaliacao','correcao_posterior'].map(stage=>[`${stage}_ms`,report.time.stages_ms[stage] ?? 0]))}],
    qp5_consumo:report=>[...Object.entries(report.consumption.by_agent_task).map(([key,usage])=>{const [agente,tarefa]=key.split('/');return {...identity(report),agente,tarefa,auxiliar:false,modelo:report.execution.settings.model,...usage};}),
      ...Object.entries(report.consumption.auxiliary).map(([modelo,usage])=>({...identity(report),agente:NONE,tarefa:NONE,auxiliar:true,modelo,...usage}))],
    devolucoes:report=>report.returns.map(item=>({...identity(report),caso:report.cases.find(value=>value.id===item.case_id).code,ciclo:item.cycle,motivo:item.reason,aceita:item.accepted,recusa:item.refusal,resposta:item.answer,orientacao:item.guidance,resolvida:item.resolved})),
  };
  return {
    data,tableNames:Object.keys(tables),
    rows:async(name,executionIds)=>{
      assert(Object.hasOwn(tables,name),'Tabela desconhecida.',404);
      const all=[];
      for(const id of executionIds)all.push(...tables[name](await data(id)));
      return all;
    },
    async csv(name,executionIds) {return table(await this.rows(name,executionIds));},
    // As mesmas tabelas numa planilha para leitura: uma aba por tabela, com cabeçalho fixo e filtro. Os valores não
    // são resumidos nem recalculados; listas viram texto separado por ponto e vírgula.
    async workbook(executionIds) {
      const reports=[];for(const id of executionIds)reports.push(await data(id));
      const workbook=new ExcelJS.Workbook();
      const cell=value=>Array.isArray(value) ? value.join('; ') : typeof value==='boolean' ? (value ? 'sim' : 'não') : value ?? '';
      const sheet=(name,rows)=>{
        const header=Object.keys(rows[0] ?? {sem_dados:''}),tab=workbook.addWorksheet(name,{views:[{state:'frozen',ySplit:1}]});
        tab.addRow(header).font={bold:true};
        for(const row of rows)tab.addRow(header.map(key=>{const value=cell(row[key]);return typeof value==='string' && value.length>32000 ? `${value.slice(0,32000)} [cortado]` : value;}));
        tab.autoFilter={from:{row:1,column:1},to:{row:1,column:header.length}};
        header.forEach((key,index)=>{const longest=Math.max(key.length,...rows.slice(0,200).map(row=>String(cell(row[key])).split('\n')[0].length));tab.getColumn(index+1).width=Math.min(60,Math.max(10,longest+2));});
      };
      sheet('Execuções',reports.map(report=>({...identity(report),situacao:report.execution.status,commit:report.execution.commit_sha,inicio:report.execution.started_at,fim:report.execution.finished_at,
        processamento_ms:report.time.processing_ms,modelo:report.execution.settings.model,esforco:report.execution.settings.effort,hash_configuracao:report.execution.settings_sha256})));
      const titles={matriz:'Matriz',qp1_apontamentos:'QP1 apontamentos',qp2_casos:'QP2 casos',qp3_testes:'QP3 testes',qp4_classificacoes:'QP4 classificações',qp5_tempo:'QP5 tempo',qp5_consumo:'QP5 consumo',devolucoes:'Devoluções'};
      for(const [name,build] of Object.entries(tables))sheet(titles[name] ?? name,reports.flatMap(build));
      return Buffer.from(await workbook.xlsx.writeBuffer());
    },
  };
}
