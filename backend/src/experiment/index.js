import pool from '../config/database.js';
import {createArtifactStore} from '../research/storage/artifacts.js';
import {createSegmentSetService} from './inputs/segment-sets.js';
import {createExperimentRouter} from './http/routes.js';

const store=createArtifactStore();
export default createExperimentRouter({segmentSets:createSegmentSetService({pool,store})});
