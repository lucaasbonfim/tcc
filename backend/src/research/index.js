import pool from '../config/database.js';
import { createArtifactStore } from './storage/artifacts.js';
import { createProjectService } from './services/projects.js';
import { createResearchRouter } from './http/routes.js';

const store = createArtifactStore();
export default createResearchRouter({ projects: createProjectService({ pool, store }), store });
