import test from 'node:test';
import assert from 'node:assert/strict';
import {access,mkdir,writeFile} from 'node:fs/promises';
import {basename,join} from 'node:path';
import {withProjectSource} from '../../shared/project-source.js';

const project={repositoryUrl:'https://github.com/example/repo',commitSha:'a'.repeat(40)};
const fakeGit=(overrides={})=>{
  const calls=[];
  return {calls,git:async(args,{cwd})=>{
    const command=args.find(arg=>['init','fetch','checkout','rev-parse'].includes(arg));calls.push({command,args,cwd});
    return {code:0,stdout:command==='rev-parse' ? `${project.commitSha}\n` : '',stderr:'',...overrides[command]};
  }};
};

test('busca somente o commit pedido e remove a cópia ao final',async()=>{
  const {git,calls}=fakeGit();let directory;
  const value=await withProjectSource(project,async path=>{directory=path;await access(path);return 'pronto';},{git});
  assert.equal(value,'pronto');assert.deepEqual(calls.map(call=>call.command),['init','fetch','checkout','rev-parse']);
  const fetch=calls[1].args;
  assert.ok(fetch.includes('https://github.com/example/repo.git') && fetch.includes(project.commitSha) && fetch.includes('protocol.allow=never'));
  assert.ok(calls.every(call=>call.args.includes('core.autocrlf=false') && call.args.includes('core.hooksPath=')));
  await assert.rejects(access(directory));
});

test('commit divergente ou indisponível não chega à preparação',async()=>{
  const action=()=>assert.fail('não deveria executar');
  await assert.rejects(withProjectSource(project,action,fakeGit({'rev-parse':{stdout:'b'.repeat(40)}})),/does not match/);
  await assert.rejects(withProjectSource(project,action,fakeGit({fetch:{code:128,stderr:'not found'}})),/unavailable/);
});

test('recusa origem e commit fora do formato',async()=>{
  for(const invalid of [{repositoryUrl:'file:///etc'},{repositoryUrl:'https://github.com/a/b;rm'},{commitSha:'main'},{commitSha:'--upload-pack=x'}])
    await assert.rejects(withProjectSource({...project,...invalid},()=>{},fakeGit()),/Invalid/);
});

test('entrega a pasta do projeto Maven quando ela é a única com pom.xml fora da raiz',async()=>{
  const layout=folders=>async(args,{cwd})=>{
    const command=args.find(arg=>['init','fetch','checkout','rev-parse'].includes(arg));
    if(command==='checkout')for(const folder of folders){await mkdir(join(cwd,folder),{recursive:true});await writeFile(join(cwd,folder,'pom.xml'),'<project/>');}
    return {code:0,stdout:command==='rev-parse' ? `${project.commitSha}
` : '',stderr:''};
  };
  assert.equal(await withProjectSource(project,async path=>basename(path),{git:layout(['backend'])}),'backend');
  assert.match(await withProjectSource(project,async path=>basename(path),{git:layout(['.'])}),/^tcc-project-source-/);
  assert.match(await withProjectSource(project,async path=>basename(path),{git:layout(['.','backend'])}),/^tcc-project-source-/);
  assert.match(await withProjectSource(project,async path=>basename(path),{git:layout(['api','web'])}),/^tcc-project-source-/);
});
