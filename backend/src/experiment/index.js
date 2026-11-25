import pool from '../config/database.js';
import {createArtifactStore} from '../research/storage/artifacts.js';
import {createSegmentSetService} from './inputs/segment-sets.js';
import {createExperimentRouter} from './http/routes.js';
import {createExperimentServices} from './services.js';

const store=createArtifactStore(),{executions,references,judgement,segmentChecks}=createExperimentServices({pool,store});
export default createExperimentRouter({segmentSets:createSegmentSetService({pool,store}),executions,references,judgement,segmentChecks});
