import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdir,mkdtemp,readdir,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,sep} from 'node:path';
import {buildProjectImage} from '../src/project-image.js';

const image=`sha256:${'b'.repeat(64)}`,commitSha='c'.repeat(40);

async function project() {
  const source=await mkdtemp(join(tmpdir(),'tcc-project-'));
  await mkdir(join(source,'src/main/java/app'),{recursive:true});await mkdir(join(source,'src/test/java/app'),{recursive:true});
  await writeFile(join(source,'pom.xml'),'<project/>');
  await writeFile(join(source,'src/main/java/app/A.java'),'package app; class A {}');
  await writeFile(join(source,'src/test/java/app/ATest.java'),'package app; class ATest {}');
  return {source,clean:()=>rm(source,{recursive:true,force:true})};
}
function fakeDocker({failOn}={}) {
  const calls=[];let contextFiles=[];
  const runDocker=async args=>{
    calls.push(args);
    if(args[0]==='build')contextFiles=await readdir(args.at(-1),{recursive:true});
    if(args[0]===failOn)return {code:1,terminated:false,stdout:'',stderr:'erro de teste'};
    return {code:0,terminated:false,stdout:args[0]==='image' ? image : '',stderr:''};
  };
  return {runDocker,calls,files:()=>contextFiles.map(path=>path.split(sep).join('/'))};
}
const libraries=async()=>[];

test('imagem usa rede só para dependências e deixa de fora os testes do projeto',async()=>{
  const {source,clean}=await project(),fake=fakeDocker();
  try {
    const built=await buildProjectImage({source,commitSha,baseImage:image},{runDocker:fake.runDocker,libraries});
    const [resolve,build]=fake.calls;
    assert.equal(resolve[0],'run');assert.ok(!resolve.includes('--network'));assert.ok(resolve.includes('dependency:copy-dependencies'));
    assert.ok(resolve.filter(arg=>arg.includes(':/project/')).every(arg=>arg.endsWith(':ro')));
    assert.ok(build.includes('--network=none'));
    assert.ok(fake.files().includes('sources/app/A.java'));assert.ok(!fake.files().some(path=>path.includes('ATest')));
    assert.equal(built.image_id,image);assert.equal(built.identity.commit_sha,commitSha);
    const again=await buildProjectImage({source,commitSha,baseImage:image},{runDocker:fakeDocker().runDocker,libraries});
    assert.deepEqual(again.identity,built.identity);assert.equal(again.tag,built.tag);
    await writeFile(join(source,'src/main/java/app/A.java'),'package app; class A { int x; }');
    const changed=await buildProjectImage({source,commitSha,baseImage:image},{runDocker:fakeDocker().runDocker,libraries});
    assert.notEqual(changed.tag,built.tag);
  }finally{await clean();}
});

test('falhas de dependência e de compilação são distinguidas',async()=>{
  const {source,clean}=await project();
  try {
    await assert.rejects(buildProjectImage({source,commitSha,baseImage:image},{runDocker:fakeDocker({failOn:'run'}).runDocker,libraries}),/Dependency resolution failed/);
    await assert.rejects(buildProjectImage({source,commitSha,baseImage:image},{runDocker:fakeDocker({failOn:'build'}).runDocker,libraries}),/Project compilation failed/);
  }finally{await clean();}
});

test('exige projeto Maven de módulo único, commit e imagem fixados',async()=>{
  const {source,clean}=await project(),options={runDocker:fakeDocker().runDocker,libraries};
  try {
    await assert.rejects(buildProjectImage({source,commitSha:'main',baseImage:image},options),/commit/);
    await assert.rejects(buildProjectImage({source,commitSha,baseImage:'node:latest'},options),/base image/);
    await rm(join(source,'pom.xml'));
    await assert.rejects(buildProjectImage({source,commitSha,baseImage:image},options),/Maven/);
  }finally{await clean();}
});
