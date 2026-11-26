import {ensure,isUuid,sha256} from '../../shared/execution-protocol.js';
import {containerArguments,docker as dockerCommand,immutableImage,resolveLimits} from './docker.js';

const MAX_CODE_BYTES=60000;
export const PROJECT_LIMITS=resolveLimits({open_files:1024});
export const PROJECT_STATUSES=Object.freeze(['executed','no_tests','compilation_error','timeout','resource_limit','invalid_report','cancelled','infrastructure_error']);
const TEST_STATUSES=['passed','failed','test_error','skipped','inconclusive'];

export function validateProjectRequest(request) {
  ensure(request?.protocol_version===2 && isUuid(request.job_id),'Invalid project execution identity');
  ensure(immutableImage(request.image_id),'Pinned project image required');
  const test=request.test;
  ensure(test && typeof test.class_name==='string' && /^(?:[A-Za-z_][A-Za-z0-9_]*\.)*[A-Z][A-Za-z0-9_]{0,99}$/.test(test.class_name) && test.class_name.length<=240,'Invalid test class name');
  ensure(typeof test.code==='string' && test.code.length>0 && Buffer.byteLength(test.code)<=MAX_CODE_BYTES && sha256(test.code)===test.sha256,'Test hash/size mismatch');
  return {...request,limits:resolveLimits({...PROJECT_LIMITS,...request.limits})};
}

function validateReport(report,request) {
  ensure(report?.protocol_version===2 && report.job_id===request.job_id && PROJECT_STATUSES.includes(report.status),'Report does not belong to this job');
  ensure(Object.keys(report.isolation ?? {}).length>0 && Object.values(report.isolation).every(value=>value===true),'Isolation not confirmed');
  ensure(Array.isArray(report.tests) && report.tests.length<=200 && report.tests.every(item=>TEST_STATUSES.includes(item.status) && typeof item.test_name==='string' && typeof item.observed==='string'),'Invalid test evidence');
  return report;
}

// Um contêiner por teste, inclusive nas reexecuções. Sem montagens da máquina e sem shell.
export async function executeProjectTest(input,{runDocker=dockerCommand,signal}={}) {
  const request=validateProjectRequest(input),name=`research-${request.job_id}`,startedAt=new Date();
  const interrupted=(status,details={})=>({protocol_version:2,job_id:request.job_id,status,isolation:null,tests:[],compilation:null,execution:null,
    stdout:'',stderr:'',resources:null,started_at:startedAt.toISOString(),finished_at:new Date().toISOString(),duration_ms:Date.now()-startedAt.getTime(),...details});
  let created=false,report;
  try {
    signal?.throwIfAborted();
    const creation=await runDocker(containerArguments(name,request.image_id,'/opt/research/run-project.mjs',request.limits),{signal});
    ensure(creation.code===0 && !creation.terminated,`Container creation failed: ${(creation.stderr ?? '').slice(0,500)}`);created=true;
    const result=await runDocker(['start','-a','-i',name],{input:`${JSON.stringify(request)}\n`,timeout:request.limits.timeout_ms,signal,maxBytes:request.limits.output_bytes});
    // Os registros só são limitados pela saída do contêiner; quem passa dela atingiu um limite de recursos, não o tempo.
    if(result.terminated)report=interrupted(signal?.aborted ? 'cancelled' : result.overflow ? 'resource_limit' : 'timeout',{stdout:result.stdout,stderr:result.stderr});
    else if(result.code!==0)report=interrupted(result.code===137 ? 'resource_limit' : 'infrastructure_error',{stderr:result.stderr});
    else report=validateReport(JSON.parse(result.stdout),request);
  }catch(error) {
    report=interrupted(signal?.aborted ? 'cancelled' : 'infrastructure_error',{stderr:String(error.message).slice(0,2000)});
  }finally {
    if(created) {
      const removed=await runDocker(['rm','-f',name],{timeout:10000});
      ensure(removed.code===0,'Container cleanup failed; executor must be disabled');
    }
  }
  return {...report,image_id:request.image_id,limits:request.limits,test_sha256:request.test.sha256,request_sha256:sha256(request)};
}
