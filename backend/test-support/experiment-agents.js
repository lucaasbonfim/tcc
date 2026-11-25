import {mkdtemp,readFile,readdir,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,sep} from 'node:path';
import {randomUUID} from 'node:crypto';
import {createAgentTasks} from '../src/experiment/agents/tasks.js';
import {testClassName} from '../src/experiment/agents/contracts.js';
import {createAgentCalls} from '../src/experiment/claude/agent-calls.js';
import {createWorkspaces} from '../src/experiment/claude/workspace.js';
import {createArtifacts} from '../src/experiment/execution/artifacts.js';
import {createOrchestrator} from '../src/experiment/execution/orchestrator.js';
import {createPauseControl} from '../src/experiment/execution/pauses.js';
import {createExecutionSettings} from '../src/experiment/execution/settings.js';
import {createExecutionFixture} from './experiment-database.js';

const model='claude-sonnet-5-5';
export const reading=extra=>({failure:null,stdout:'{}',format_errors:[],claude_code_version:'2.1.330',response_models:[model],auxiliary_models:[],usage:{input:1,output:1,cache_read:0,cache_creation:0},
  session_usage:{[model]:{outputTokens:1}},compactions:0,retries:[],rate_limit:null,elapsed_ms:1,...extra});
export const caseOutput=extra=>({id_regra:'PROJ-R01',titulo:'Caso',objetivo:'o',segmentos:['PROJ-S001'],pre_condicoes:[],dados_entrada:[],passos:['x'],resultado_esperado:'r',tipo_cenario:'positivo',
  tecnica:'nenhuma',tecnica_justificativa:'x',automatizavel:true,automatizacao_justificativa:'x',...extra});
const evidence={D1:['mensagem_do_compilador','trecho_do_teste'],D3:['resultado_esperado','trecho_do_requisito'],D4:['regra_do_caso','trecho_da_verificacao','resultado_da_execucao'],D2:['registro_da_excecao','trecho_da_preparacao']};
export const returned=reason=>({motivo:reason,evidencias:evidence[reason].map(tipo=>({tipo,texto:'x'}))});

// Agentes simulados: cada um responde pela tarefa pedida, lendo os arquivos que de fato recebeu.
// `script` pode substituir a resposta de uma tarefa; as demais seguem o caminho sem problemas.
export function simulatedClient({script={},log=[]}={}) {
  return async request=>{
    const task=request.prompt.match(/^Tarefa: (\w+)/)?.[1] ?? 'formato',files={};
    for(const entry of (await readdir(request.workspace,{recursive:true,withFileTypes:true})).filter(item=>item.isFile())) {
      const path=join(entry.parentPath ?? entry.path,entry.name);files[path.slice(request.workspace.length+1).split(sep).join('/')]=await readFile(path,'utf8');
    }
    const cases=files['casos.json'] ? JSON.parse(files['casos.json']).map(item=>item.codigo_caso) : [],count=log.filter(item=>item.task===task).length+1;
    log.push({task,session:request.sessionId,resume:request.resume,files:Object.keys(files),content:Object.values(files).join('\n'),cases});
    const test=code=>({codigo_caso:code,pacote:null,codigo:`class ${testClassName(code)} { @Test void versao${count}() {} }`,impedimento:null});
    const requested=files['pedidos.json'] ? JSON.parse(files['pedidos.json']).map(item=>item.codigo_caso) : [];
    const defaults={
      analise:()=>({apontamentos:[{tipo:'omissao',segmentos:['PROJ-S001'],descricao:'d',justificativa:'j'}],duvidas:[{segmentos:[],duvida:'?'}]}),
      casos:()=>({casos:[caseOutput(),caseOutput({titulo:'Outro'})],duvidas:[]}),
      testes:()=>({testes:cases.map(test)}),correcao:()=>({testes:cases.map(test)}),
      revisao:()=>({revisoes:cases.map(codigo_caso=>({codigo_caso,decisao:'liberado',problemas:[]}))}),
      avaliacao:()=>({avaliacoes:cases.map(codigo_caso=>evaluation(codigo_caso))}),
      devolucao:()=>({respostas:requested.map(codigo_caso=>({codigo_caso,acao:'manter_caso',orientacao:'Ajuste.',caso:null,fundamento:null}))}),
    };
    const value=await (script[task] ?? defaults[task])({cases,files,count,requested,base:defaults[task]});
    return value?.failure!==undefined ? reading(value) : reading({output:value,tool_uses:Object.keys(files).map(path=>({tool:'Read',input:{file_path:path},failed:false,message:null}))});
  };
}
export async function withOrchestrator(context,{script={},execute,configuration='multi_agent',limits={}}={},action) {
  const root=await mkdtemp(join(tmpdir(),'tcc-orchestrator-')),log=[];
  const clientFor=simulatedClient({script,log});
  try {
    const {pool,store}=context,artifacts=createArtifacts({pool}),environment=async()=>({claudeCodeVersion:'2.1.330',application:{commit:'c'.repeat(40),modified:false},embedding:{model:'sintetico',digest:'digest-1'}});
    const fixture=await createExecutionFixture(context),settings=createExecutionSettings({pool,environment});
    const [execution]=await settings.create({code_version_id:fixture.code_version_id,segment_set_id:fixture.segment_set_id,system_version:'original',repetitions:1,configurations:[configuration],
      effort:'medium',review_rounds:2,correction_cycles:2,retrieved_segments:3,retrieved_code_units:3,...limits});
    const indexId=randomUUID();
    await pool.query(`INSERT INTO experiment.retrieval_indexes(id,kind,code_version_id,embedding_model,embedding_digest,dimensions,content_sha256,unit_count,elapsed_ms) VALUES($1,'code',$2,'s',$3,1,$4,1,1)`,
      [indexId,fixture.code_version_id,randomUUID(),'0'.repeat(64)]);
    await pool.query("INSERT INTO experiment.retrieval_units(index_id,key,path,symbol,kind,content,search,embedding) VALUES($1,'A.java#A','A.java','A','class','class A { /* CODIGO-DO-SISTEMA */ }','','[1]')",[indexId]);
    const runs=[];
    const orchestrator=createOrchestrator({pool,artifacts,settings,tasks:createAgentTasks({calls:createAgentCalls({pool,store,client:clientFor,workspaces:createWorkspaces(root)})}),
      calls:createAgentCalls({pool,store,client:clientFor,workspaces:createWorkspaces(root)}),pauses:createPauseControl({pool,sleep:async()=>{}}),
      indexes:{requirements:async()=>({id:indexId}),code:async()=>({id:indexId})},
      search:async({task})=>({retrieval_id:randomUUID(),units:task.startsWith('context') ? [{key:'A.java#A'}] : []}),
      executor:{prepareImage:async()=>({image_id:`sha256:${'e'.repeat(64)}`}),runTest:async request=>{runs.push(request);
        return {status:'executed',tests:[{test_name:'t()',status:'passed',observed:'ok'}],compilation:{exit_code:0,stdout:'',stderr:''},execution:{exit_code:0,timed_out:false,stderr:''},stdout:'',stderr:'',duration_ms:1,
          ...(await execute?.(request,runs.length))};}}});
    const state=async()=>(await pool.query('SELECT * FROM experiment.executions WHERE id=$1',[execution.id])).rows[0];
    const cases=()=>artifacts.cases(execution.id);
    const steps=async()=>(await pool.query('SELECT key FROM experiment.execution_steps WHERE execution_id=$1 ORDER BY finished_at,key',[execution.id])).rows.map(row=>row.key);
    return await action({execution,run:options=>orchestrator(execution.id,options),log,runs,state,cases,steps,artifacts,pool,tasks:()=>log.map(item=>item.task)});
  }finally{await rm(root,{recursive:true,force:true});}
}
export function evaluation(codigo_caso,classificacao='conforme',reason=null) {
  return {codigo_caso,classificacao,segmento:'PROJ-S001',trecho_requisito:'x',registro:'execucao',trecho_log:'x',justificativa:'j',elementos_ausentes:[],devolucao:reason ? returned(reason) : null};
}
