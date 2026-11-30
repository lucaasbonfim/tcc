import * as contracts from './contracts.js';
import * as inputs from './inputs.js';

export const TASK_LIMITS=Object.freeze({maxTurns:60,timeoutMs:1800000});
// Arquivos que são novos para a sessão nas duas configurações. Exigir a releitura do que o agente central já
// leu ou produziu recusaria as saídas dele, e não as dos agentes separados. A consulta aos demais fica registrada.
const REQUIRED=Object.freeze({analise:/^segmentos/,casos:/^regras/,testes:/^casos/,correcao:/^pedidos/,revisao:null,avaliacao:/^registros\/.*\.json$/,devolucao:/^pedidos/});
const codes=cases=>cases.map(item=>item.code),ids=segments=>segments.map(segment=>segment.internal_id);

// Cada tarefa prepara somente o que o agente pode ver, pede a saída no esquema e confere o resultado.
// As mesmas tarefas atendem às duas configurações; o que muda é a sessão em que são executadas.
export function createAgentTasks({calls,limits=TASK_LIMITS}) {
  async function run(session,task,files,schema,validate,{signal,notes}={}) {
    const request={task,files,prompt:inputs.taskPrompt(task,files,notes),schema,...limits};
    return calls.call(session,request,{signal,validate:(output,read)=>{
      const unread=inputs.unreadFiles(files,read.tool_uses).filter(path=>REQUIRED[task]?.test(path));
      return [...unread.map(path=>`arquivo da tarefa não lido: ${path}`),...validate(output)];
    }});
  }
  return {
    analyze:(session,{segments},options)=>
      run(session,'analise',inputs.segmentFiles(segments),contracts.ANALYSIS_SCHEMA,contracts.validateAnalysis(ids(segments)),options),

    elaborate:(session,{segments,rules},options)=>
      run(session,'casos',[inputs.ruleFile(rules),...inputs.segmentFiles(segments)],contracts.CASES_SCHEMA,
        contracts.validateCases({segmentIds:ids(segments),ruleIds:rules.map(rule=>rule.code)}),options),

    buildTests:(session,{cases,segments,code},options)=>
      run(session,'testes',[inputs.caseFile(cases),...inputs.segmentFiles(segments,'requisitos'),...inputs.codeFiles(code)],contracts.TESTS_SCHEMA,contracts.validateTests(codes(cases)),options),

    // `requests` traz os pedidos da revisão ou as orientações da devolução.
    fixTests:(session,{cases,tests,requests,segments,code},options)=>
      run(session,'correcao',[inputs.requestFile(requests),inputs.caseFile(cases),...inputs.testFiles(tests),...inputs.segmentFiles(segments,'requisitos'),...inputs.codeFiles(code)],
        contracts.TESTS_SCHEMA,contracts.validateTests(codes(cases)),options),

    review:(session,{cases,tests,segments,code},options)=>
      run(session,'revisao',[inputs.caseFile(cases),...inputs.testFiles(tests),...inputs.segmentFiles(segments,'requisitos'),...inputs.codeFiles(code)],
        contracts.REVIEW_SCHEMA,contracts.validateReview(codes(cases)),options),

    evaluate:(session,{cases,tests,executions,segments,code},options)=>
      run(session,'avaliacao',[inputs.caseFile(cases,{forEvaluator:true}),...inputs.testFiles(tests,{forEvaluator:true}),...inputs.executionFiles(executions),
        ...inputs.segmentFiles(segments,'requisitos'),...inputs.codeFiles(code)],contracts.EVALUATION_SCHEMA,
      contracts.validateEvaluation({caseCodes:codes(cases),segmentIds:ids(segments)}),options),

    // Quem trata a devolução não vê o código, como na elaboração dos casos: só o pedido e o que ele evidencia.
    answerReturns:(session,{cases,requests,segments},options)=>
      run(session,'devolucao',[inputs.requestFile(requests),inputs.caseFile(cases),...inputs.segmentFiles(segments)],contracts.RETURN_SCHEMA,
        contracts.validateReturn({caseCodes:codes(cases),segmentIds:ids(segments)}),options),
  };
}
