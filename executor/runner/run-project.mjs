import {existsSync,mkdirSync,readFileSync,readdirSync,writeFileSync} from 'node:fs';
import {networkInterfaces} from 'node:os';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {dirname} from 'node:path';

const MEBIBYTE=1048576;
const cgroup=name=>{try{return readFileSync(`/sys/fs/cgroup/${name}`,'utf8').trim();}catch{return null;}};

async function readRequest() {
  const chunks=[];let bytes=0;
  for await(const chunk of process.stdin) {
    const buffer=Buffer.from(chunk);bytes+=buffer.length;
    if(bytes>MEBIBYTE)throw new Error('Request too large');
    chunks.push(buffer);if(buffer.includes(10))break;
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

// Os controles são conferidos dentro do próprio contêiner, com os limites pedidos para este teste.
function isolation(limits) {
  const status=readFileSync('/proc/self/status','utf8');
  const mounts=readFileSync('/proc/mounts','utf8').split('\n').map(line=>line.split(' '));
  const tmpfs=path=>mounts.find(parts=>parts[1]===path && parts[2]==='tmpfs')?.[3].split(',') ?? [];
  const kib=bytes=>`size=${bytes/1024}k`;
  const checks={
    container:existsSync('/opt/research/container-only'),
    non_root:process.getuid()===1000,
    read_only_root:mounts.find(parts=>parts[1]==='/')?.[3].split(',').includes('ro') ?? false,
    no_capabilities:/CapEff:\s+0+\s/.test(status),
    no_new_privileges:/NoNewPrivs:\s+1/.test(status),
    seccomp:/Seccomp:\s+2/.test(status),
    network_none:Object.keys(networkInterfaces()).every(name=>name==='lo'),
    no_docker_socket:!existsSync('/var/run/docker.sock'),
    memory:cgroup('memory.max')===String(limits.memory),
    pids:cgroup('pids.max')===String(limits.pids),
    cpu:cgroup('cpu.max')===`${limits.cpus*100000} 100000`,
    work:tmpfs('/work').includes(kib(limits.work_bytes)) && tmpfs('/work').includes('noexec'),
    tmp:tmpfs('/tmp').includes(kib(limits.tmp_bytes)) && tmpfs('/tmp').includes('noexec'),
  };
  const failed=Object.entries(checks).filter(([,passed])=>!passed).map(([name])=>name);
  if(failed.length)throw new Error(`Isolation check failed: ${failed.join(', ')}`);
  return checks;
}

const request=await readRequest(),{test,limits}=request,started=Date.now(),deadline=started+limits.timeout_ms-3000;
const checks=isolation(limits);
if(createHash('sha256').update(test.code).digest('hex')!==test.sha256)throw new Error('Test code hash mismatch');

const path=`/work/source/${test.class_name.replaceAll('.','/')}.java`,classes='/work/classes';
mkdirSync(dirname(path),{recursive:true});mkdirSync(classes);writeFileSync(path,test.code);
const agent=readdirSync('/opt/project/libraries').find(name=>name.startsWith('mockito-core-'));
if(!agent)throw new Error('Mockito missing from project image');
const heap=`-Xmx${Math.floor(limits.memory/MEBIBYTE/2)}m`;
const project='/opt/project/classes:/opt/project/dependencies/*',libraries='/opt/research/junit.jar:/opt/project/libraries/*';

function execute(argv) {
  const begin=Date.now(),remaining=deadline-begin;
  if(remaining<=0)return {argv,exit_code:null,timed_out:true,duration_ms:0,stdout:'',stderr:''};
  const result=spawnSync(argv[0],argv.slice(1),{encoding:'utf8',cwd:'/work',timeout:remaining,killSignal:'SIGKILL',maxBuffer:limits.output_bytes,
    env:{PATH:process.env.PATH,HOME:'/work',LANG:'C.UTF-8'}});
  return {argv,exit_code:result.status,timed_out:result.error?.code==='ETIMEDOUT',overflow:result.error?.code==='ENOBUFS',signal:result.signal ?? null,duration_ms:Date.now()-begin,
    stdout:result.stdout ?? '',stderr:result.stderr ?? ''};
}

const compilation=execute(['javac',`-J${heap}`,'-proc:none','-encoding','UTF-8','-cp',`${libraries}:${project}`,'-d',classes,path]);
let status,execution=null,tests=[],captured={stdout:'',stderr:''};
if(compilation.timed_out)status='timeout';
else if(compilation.exit_code!==0)status='compilation_error';
else {
  execution=execute(['java',heap,'-Djava.awt.headless=true',`-Dresearch.output_bytes=${limits.output_bytes}`,'-Djava.io.tmpdir=/tmp',`-javaagent:/opt/project/libraries/${agent}`,
    '-cp',`/opt/research/classes:${libraries}:${classes}:${project}`,'ResearchJUnitRunner',test.class_name]);
  if(execution.timed_out)status='timeout';
  else {
    try {
      const report=JSON.parse(execution.stdout);
      if(execution.exit_code!==0 || !Array.isArray(report.tests) || report.tests.length===0)throw new Error('Invalid report');
      tests=report.tests;captured={stdout:report.stdout ?? '',stderr:report.stderr ?? ''};
      status=report.overflow===true ? 'resource_limit' : tests.some(item=>item.status!=='inconclusive') ? 'executed' : 'no_tests';
    }catch{status=execution.signal ? 'resource_limit' : 'invalid_report';}
  }
}
const events=Object.fromEntries((cgroup('memory.events') ?? '').split('\n').filter(Boolean).map(line=>line.split(' ')));
if(Number(events.oom_kill)>0 || compilation.overflow || execution?.overflow)status='resource_limit';
process.stdout.write(JSON.stringify({protocol_version:2,job_id:request.job_id,status,isolation:checks,
  started_at:new Date(started).toISOString(),finished_at:new Date().toISOString(),duration_ms:Date.now()-started,
  compilation,execution:execution && {...execution,stdout:''},tests,...captured,
  resources:{memory_peak_bytes:Number(cgroup('memory.peak')) || null,memory_oom_kills:Number(events.oom_kill) || 0}}));
