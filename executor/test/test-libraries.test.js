import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {sha256} from '../../shared/execution-protocol.js';
import {LIBRARIES_LOCK,provisionTestLibraries} from '../src/test-libraries.js';

async function setup() {
  const root=await mkdtemp(join(tmpdir(),'tcc-libs-')),content=Buffer.from('conteudo do jar'),lockFile=join(root,'lock.json');
  await writeFile(lockFile,JSON.stringify({repository:'https://repo.example/',libraries:[{path:'a/b/lib-1.jar',sha256:sha256(content)}]}));
  return {root,content,lockFile,directory:join(root,'vendor'),clean:()=>rm(root,{recursive:true,force:true})};
}

test('baixa uma vez, confere o hash e reaproveita o arquivo',async()=>{
  const {content,lockFile,directory,clean}=await setup();let downloads=0;
  const fetchImpl=async url=>{downloads++;assert.equal(url,'https://repo.example/a/b/lib-1.jar');return new Response(content);};
  try {
    const [file]=await provisionTestLibraries({lockFile,directory,fetchImpl});
    assert.deepEqual(await readFile(file.path),content);
    await provisionTestLibraries({lockFile,directory,fetchImpl});assert.equal(downloads,1);
  }finally{await clean();}
});

test('recusa conteúdo divergente e download indisponível',async()=>{
  const {lockFile,directory,clean}=await setup();
  try {
    await assert.rejects(provisionTestLibraries({lockFile,directory,fetchImpl:async()=>new Response('outro')}),/checksum/);
    await assert.rejects(provisionTestLibraries({lockFile,directory,fetchImpl:async()=>new Response('',{status:404})}),/unavailable/);
  }finally{await clean();}
});

test('lista fixa uma única versão do Mockito',async()=>{
  const lock=JSON.parse(await readFile(LIBRARIES_LOCK,'utf8'));
  assert.equal(lock.libraries.filter(library=>library.path.includes('/mockito-core/')).length,1);
  assert.ok(lock.libraries.every(library=>/^[a-f0-9]{64}$/.test(library.sha256)));
});
