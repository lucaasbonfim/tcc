import test from 'node:test';
import assert from 'node:assert/strict';
import {applicationVersion} from '../../src/experiment/services.js';

const git=(head,status)=>async(_command,args)=>({stdout:args[0]==='rev-parse' ? `${head}\n` : status});

test('identifica o commit em uso e se há alteração em arquivo versionado',async()=>{
  const commit='a'.repeat(40);
  assert.deepEqual(await applicationVersion({run:git(commit,'')}),{commit,modified:false});
  assert.deepEqual(await applicationVersion({run:git(commit,' M backend/src/app.js\n')}),{commit,modified:true});
  assert.match((await applicationVersion()).commit,/^[a-f0-9]{40}$/);
});
