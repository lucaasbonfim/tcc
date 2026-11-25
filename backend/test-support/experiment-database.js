import {randomUUID} from 'node:crypto';
import pg from 'pg';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {migrate} from '../src/research/migrate.js';
import {createArtifactStore} from '../src/research/storage/artifacts.js';
import {createProjectService} from '../src/research/services/projects.js';
import {createSegmentSetService} from '../src/experiment/inputs/segment-sets.js';

export const databaseUrl=process.env.TEST_DATABASE_URL;
if(databaseUrl && !new URL(databaseUrl).pathname.startsWith('/tcc_test_'))throw new Error('Utilize banco separado tcc_test_.');

// Banco e armazenamento temporários, com um projeto e um documento de uma página.
export async function withExperiment(action,{documentText='[RF001] Registrar usuários. O sistema deve permitir o registro.'}={}) {
  const pool=new pg.Pool({connectionString:databaseUrl}),directory=await mkdtemp(join(tmpdir(),'tcc-experiment-'));
  try {
    await migrate(pool);
    const store=createArtifactStore(directory);
    const projects=createProjectService({pool,store,resolveCode:async(repository_url,requested_ref)=>({repository_url,requested_ref,commit_sha:'a'.repeat(40),inspection:{}})});
    const project=await projects.create({name:'Projeto de integração',repository_url:'https://github.com/example/repo',requested_ref:'main'});
    const document=await projects.addDocument(project.id,Buffer.from(documentText),'requisitos.txt','text/plain');
    return await action({pool,store,projects,project,document});
  }finally{await pool.end();await rm(directory,{recursive:true,force:true});}
}

export const segmentsFile=(document,texts)=>({versao_formato:'1',documento_sha256:document.sha256,segmentos:texts.map((texto_literal,index)=>({
  id_interno:`PROJ-S00${index+1}`,id_original:'RF001',tipo:'Requisito funcional',paginas:[1],texto_literal,transcricao_de_imagem:false}))});

// Execução mínima, com conjunto congelado, para os testes das etapas seguintes.
export async function createExecutionFixture({pool,store,projects,project,document},{configuration='multi_agent'}={}) {
  const sets=createSegmentSetService({pool,store});
  const set=await sets.import(project.id,document.id,segmentsFile(document,['O sistema deve permitir o registro.']));
  await sets.importRules(project.id,set.id,{versao_formato:'1',regras:[{id_regra:'PROJ-R01',enunciado:'Regra.',segmentos:['PROJ-S001']}]});
  await sets.freeze(project.id,set.id);
  const {versions}=await projects.detail(project.id);
  return (await pool.query(`INSERT INTO experiment.executions(id,project_id,code_version_id,segment_set_id,configuration,system_version,repetition,settings,settings_sha256,status,started_at)
    VALUES($1,$2,$3,$4,$5,'original',1,'{}',$6,'running',now()) RETURNING *`,[randomUUID(),project.id,versions[0].id,set.id,configuration,'0'.repeat(64)])).rows[0];
}
