// Exclusivo da suíte E2E. Nunca montar no servidor da aplicação.
import express from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import bcrypt from 'bcryptjs';
import pg from 'pg';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createArtifactStore } from '../src/research/storage/artifacts.js';
import { createProjectService } from '../src/research/services/projects.js';
import { createResearchRouter } from '../src/research/http/routes.js';
import { createSegmentSetService } from '../src/experiment/inputs/segment-sets.js';
import { createExperimentRouter } from '../src/experiment/http/routes.js';
import { errorHandler } from '../src/middlewares/errorHandler.js';
import { createExperimentFixture } from './experiment-browser.js';

const url = process.env.TEST_DATABASE_URL;
if (!url || !new URL(url).pathname.startsWith('/tcc_test_')) throw new Error('E2E exige TEST_DATABASE_URL com banco tcc_test_.');
process.env.AUTH_SECRET = 'e2e-test-session-secret-not-for-production';
process.env.ADMIN_EMAIL = 'researcher@example.test';
process.env.ADMIN_PASSWORD_HASH = await bcrypt.hash('E2E-Research-Only',4);
process.env.FRONTEND_URL = 'http://localhost:5178';
const pool = new pg.Pool({ connectionString:url });
const { migrate } = await import('../src/research/migrate.js');
await migrate(pool);
const root = await mkdtemp(join(tmpdir(),'tcc-e2e-')), store = createArtifactStore(root);
const projects = createProjectService({ pool,store,resolveCode:async (repository_url,requested_ref) => ({ repository_url,requested_ref:requested_ref || 'main',commit_sha:'a'.repeat(40),inspection:{} }) });
const experiment = createExperimentFixture({ pool,store,root });
const app = express();
app.use(cors({ origin:process.env.FRONTEND_URL,credentials:true }));
app.use(cookieParser()); app.use(express.json({ limit:'256kb' }));
const { default:authRoutes } = await import('../src/routes/auth.routes.js');
app.use('/api/auth',authRoutes);
// Os testes compartilham o mesmo endereço local: limites maiores que os da aplicação.
const limits = { importLimit:300,requestLimit:10000 };
app.use('/api/research',createResearchRouter({ projects,store,...limits }));
app.use('/api/experiment',createExperimentRouter({ segmentSets:createSegmentSetService({ pool,store }),...experiment,...limits }));
app.use(errorHandler);
const server = app.listen(3101,'127.0.0.1',() => console.log('Servidor E2E isolado http://127.0.0.1:3101 (somente fixtures técnicas).'));
const stopping = new AbortController();
let processing = false;
const timer = setInterval(async () => {
  if (processing) return;
  processing = true;
  try { await experiment.queue.processOne({ signal:stopping.signal }); } catch (error) { console.error('Falha na fila E2E.',error.message); } finally { processing = false; }
},200);
async function stop() { clearInterval(timer);stopping.abort(new Error('Encerrado.'));server.closeAllConnections();server.close();await pool.end();await rm(root,{ recursive:true,force:true });process.exit(); }
process.on('SIGTERM',stop);process.on('SIGINT',stop);
