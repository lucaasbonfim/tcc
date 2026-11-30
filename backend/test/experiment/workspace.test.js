import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,readdir,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createWorkspaces} from '../../src/experiment/claude/workspace.js';

const session='3f2b8c1e-6f2a-4c0d-9a53-0d5f2f1b7a10';
const withRoot=async action=>{
  const root=await mkdtemp(join(tmpdir(),'tcc-workspace-'));
  try{return await action(createWorkspaces(root),root);}finally{await rm(root,{recursive:true,force:true});}
};

test('contém apenas o conteúdo da chamada atual',()=>withRoot(async workspaces=>{
  const first=await workspaces.prepare(session,[{path:'segmentos.json',content:'[]'},{path:'codigo/Servico.java',content:'class Servico {}'}]);
  assert.deepEqual(first.manifest.map(file=>file.path),['codigo/Servico.java','segmentos.json']);
  assert.match(first.manifest[0].sha256,/^[a-f0-9]{64}$/);
  await writeFile(join(first.directory,'sobra.txt'),'deixado por outra chamada');
  const second=await workspaces.prepare(session,[{path:'casos.json',content:'[1]'}]);
  assert.equal(second.directory,first.directory);assert.deepEqual(await readdir(second.directory),['casos.json']);
  assert.equal(await readFile(join(second.directory,'casos.json'),'utf8'),'[1]');
}));

test('recusa caminhos que saem do diretório, repetidos, vazios ou de outro tipo',()=>withRoot(async workspaces=>{
  for(const path of ['../gabarito.json','/etc/passwd','a/../../b.json','C:/x.json','.env','CLAUDE','a.exe',''])
    await assert.rejects(workspaces.prepare(session,[{path,content:'x'}]),/inválido/);
  await assert.rejects(workspaces.prepare(session,[{path:'a.json',content:'x'},{path:'a.json',content:'y'}]),/inválido/);
  await assert.rejects(workspaces.prepare(session,[{path:'a.json',content:''}]),/vazio/);
  await assert.rejects(workspaces.prepare('../x',[]),/Identificador/);
}));

test('instruções ficam fora do diretório e mudam de arquivo com o conteúdo',()=>withRoot(async workspaces=>{
  const {directory}=await workspaces.prepare(session,[{path:'a.json',content:'x'}]);
  const one=await workspaces.instructions('Você é o Agente 1.'),two=await workspaces.instructions('Você é o Agente 2.');
  assert.notEqual(one.file,two.file);assert.ok(!one.file.startsWith(directory));assert.equal(await readFile(one.file,'utf8'),'Você é o Agente 1.');
  await assert.rejects(workspaces.instructions(' '),/obrigatórias/);
}));
