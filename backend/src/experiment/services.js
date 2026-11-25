import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createAgentTasks} from './agents/tasks.js';
import {createAgentCalls} from './claude/agent-calls.js';
import {claudeExecutable,createClaudeClient} from './claude/client.js';
import {claudeEnvironment} from './claude/environment.js';
import {createWorkspaces} from './claude/workspace.js';
import {createArtifacts} from './execution/artifacts.js';
import {createProjectExecutorClient} from './execution/executor-client.js';
import {createOrchestrator} from './execution/orchestrator.js';
import {createPauseControl} from './execution/pauses.js';
import {createExecutionService} from './execution/executions.js';
import {createQueue} from './execution/queue.js';
import {createExecutionSettings} from './execution/settings.js';
import {createReferenceService} from './judgement/references.js';
import {createJudgementService} from './judgement/rounds.js';
import {createSegmentCheckService} from './judgement/segment-checks.js';
import {createReport} from './metrics/report.js';
import {createEmbeddings} from './retrieval/embeddings.js';
import {createRetrievalIndexes} from './retrieval/indexes.js';
import {createSearch} from './retrieval/search.js';

const exec=promisify(execFile);
export async function claudeCodeVersion() {
  const {stdout}=await exec(claudeExecutable(),['--version'],{env:claudeEnvironment(),windowsHide:true,timeout:30000});
  return stdout.match(/\d+\.\d+\.\d+/)?.[0] ?? null;
}

// Commit da aplicação em uso e se há arquivos versionados alterados em relação a ele.
export async function applicationVersion({run=exec,cwd=dirname(fileURLToPath(import.meta.url))}={}) {
  const git=async(...args)=>(await run('git',args,{cwd,windowsHide:true,timeout:30000})).stdout.trim();
  return {commit:await git('rev-parse','HEAD'),modified:(await git('status','--porcelain','--untracked-files=no','--',':/'))!==''};
}

// Montagem das partes reais. Os testes montam as mesmas partes com substitutos.
export function createExperimentServices({pool,store,embeddings=createEmbeddings(),client=createClaudeClient(),workspaces=createWorkspaces(),executor=createProjectExecutorClient(),withSource,
  environment=async()=>({claudeCodeVersion:await claudeCodeVersion(),application:await applicationVersion(),embedding:await embeddings.identity()})}) {
  const calls=createAgentCalls({pool,store,client,workspaces}),artifacts=createArtifacts({pool}),pauses=createPauseControl({pool});
  const settings=createExecutionSettings({pool,environment});
  const run=createOrchestrator({pool,artifacts,calls,tasks:createAgentTasks({calls}),pauses,settings,executor,
    indexes:createRetrievalIndexes({pool,embeddings,withSource}),search:createSearch({pool,embeddings})});
  const queue=createQueue({pool,run,pauses}),report=createReport({pool}),references=createReferenceService({pool});
  return {settings,artifacts,pauses,run,queue,report,executions:createExecutionService({pool,settings,queue,report}),references,segmentChecks:createSegmentCheckService({pool,store}),judgement:createJudgementService({pool,store,references})};
}
