import pg from 'pg';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {migrate} from '../src/research/migrate.js';
import {createArtifactStore} from '../src/research/storage/artifacts.js';
import {createProjectService} from '../src/research/services/projects.js';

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
