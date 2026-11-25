import 'dotenv/config';
import {setTimeout as delay} from 'node:timers/promises';
import pool from '../config/database.js';
import {assertMigrations} from '../research/migrate.js';
import {createArtifactStore} from '../research/storage/artifacts.js';
import {createExperimentServices} from './services.js';

const controller=new AbortController(),{signal}=controller;
const stop=()=>controller.abort(new Error('Processo encerrado.'));
for(const name of ['SIGINT','SIGTERM'])process.on(name,stop);
process.on('message',message=>{if(message?.type==='shutdown')stop();});

try {
  await assertMigrations();
  const {queue}=createExperimentServices({pool,store:createArtifactStore()});
  console.log('Fila do experimento iniciada.');
  while(!signal.aborted) {
    const done=await queue.processOne({signal}).catch(error=>({outcome:'error',error:error.message}));
    if(done)console.log(`Execução ${done.id ?? ''}: ${done.outcome}${done.error ? ` (${done.error})` : ''}`);
    await delay(done ? 1000 : 5000,undefined,{signal}).catch(()=>{});
  }
}catch(error){console.error(error.message);process.exitCode=1;}
finally{await pool.end();}
