// Exclusivo da suíte E2E: o experimento completo, com agentes, embeddings e executor simulados. Não usa cota do modelo.
import {mkdir,mkdtemp,rm,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {createWorkspaces} from '../src/experiment/claude/workspace.js';
import {createExperimentServices} from '../src/experiment/services.js';
import {evaluation,simulatedClient} from './experiment-agents.js';

export function createExperimentFixture({pool,store,root}) {
  const embeddings={identity:async()=>({model:'sintetico',digest:'e2e-fixture',ollama_version:'0'}),embed:async texts=>texts.map(()=>[1,1])};
  async function withSource(_project,action) {
    const directory=await mkdtemp(join(root,'source-'));
    try {
      await mkdir(join(directory,'src/main/java'),{recursive:true});
      await writeFile(join(directory,'src/main/java/UsuarioService.java'),'class UsuarioService { void registrar() {} }');
      return await action(directory);
    }finally{await rm(directory,{recursive:true,force:true});}
  }
  const executor={prepareImage:async()=>({image_id:`sha256:${'e'.repeat(64)}`}),runTest:async()=>({status:'executed',tests:[{test_name:'registra()',status:'passed',observed:'Teste aprovado.'}],
    compilation:{exit_code:0,stdout:'',stderr:''},execution:{exit_code:0,timed_out:false,stderr:''},stdout:'',stderr:'',duration_ms:1})};
  const client=simulatedClient({script:{avaliacao:({cases})=>({avaliacoes:cases.map((code,index)=>evaluation(code,index===0 ? 'divergencia' : 'conforme'))})}});
  return createExperimentServices({pool,store,embeddings,withSource,executor,client,workspaces:createWorkspaces(join(root,'workspaces')),
    environment:async()=>({claudeCodeVersion:'2.1.330',application:{commit:'c'.repeat(40),modified:false},embedding:await embeddings.identity()})});
}
