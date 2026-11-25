import test from 'node:test';
import assert from 'node:assert/strict';
import {containerArguments,LIMITS,resolveLimits} from '../src/docker.js';

const name='research-3f2b8c1e-6f2a-4c0d-9a53-0d5f2f1b7a10',image=`sha256:${'a'.repeat(64)}`;
const valueOf=(args,flag)=>args[args.indexOf(flag)+1];

test('sem alterações, o contêiner mantém os limites originais',()=>{
  assert.deepEqual(resolveLimits(),LIMITS);
  const args=containerArguments(name,image);
  assert.equal(valueOf(args,'--memory'),'256m');assert.equal(valueOf(args,'--memory-swap'),'256m');
  assert.equal(valueOf(args,'--pids-limit'),'64');assert.equal(valueOf(args,'--ulimit'),'nofile=128:128');
  assert.ok(args.includes('/work:rw,noexec,nosuid,nodev,size=64m,uid=1000,gid=1000,mode=0700'));
  assert.ok(args.includes('/tmp:rw,noexec,nosuid,nodev,size=16m,uid=1000,gid=1000,mode=0700'));
});

test('limites ajustados chegam ao contêiner sem afrouxar o isolamento',()=>{
  const limits=resolveLimits({memory:536870912,open_files:1024,timeout_ms:90000}),args=containerArguments(name,image,undefined,limits);
  assert.equal(valueOf(args,'--memory'),'512m');assert.equal(valueOf(args,'--memory-swap'),'512m');assert.equal(valueOf(args,'--ulimit'),'nofile=1024:1024');
  for(const flag of ['--read-only','--cap-drop','--network','--security-opt'])assert.ok(args.includes(flag));
  assert.equal(valueOf(args,'--network'),'none');
});

test('recusa limites desconhecidos, fora da faixa ou fracionados',()=>{
  assert.throws(()=>resolveLimits({network:'host'}),/Unknown/);
  assert.throws(()=>resolveLimits({memory:1}),/range/);
  assert.throws(()=>resolveLimits({timeout_ms:3600000}),/range/);
  assert.throws(()=>resolveLimits({memory:268435457}),/whole MiB/);
});
