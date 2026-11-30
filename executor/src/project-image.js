import {cp,mkdir,mkdtemp,readdir,readFile,rm,stat} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {ensure,sha256} from '../../shared/execution-protocol.js';
import {docker as dockerCommand,immutableImage} from './docker.js';
import {provisionTestLibraries} from './test-libraries.js';

export const MAVEN_IMAGE='maven@sha256:308cba8b638ed7e4658cea3f8399066219466211c805f6d5728c3c9c7614661b';
const fromExecutor=path=>fileURLToPath(new URL(`../${path}`,import.meta.url));
const exists=async path=>{try{await stat(path);return true;}catch(error){if(error.code==='ENOENT')return false;throw error;}};

async function listFiles(directory,prefix='') {
  const files=[];
  for(const entry of await readdir(join(directory,prefix),{withFileTypes:true})) {
    const path=prefix ? `${prefix}/${entry.name}` : entry.name;
    ensure(!entry.isSymbolicLink(),`Symbolic link in project source: ${path}`);
    if(entry.isDirectory())files.push(...await listFiles(directory,path));else if(entry.isFile())files.push(path);
  }
  return files.sort();
}

export async function hashDirectory(directory) {
  const files=[];
  for(const path of await listFiles(directory))files.push({path,sha256:sha256(await readFile(join(directory,path)))});
  return {files,sha256:sha256(files)};
}

// Prepara uma imagem por versão de projeto: dependências resolvidas uma vez, com rede, e código
// compilado sem rede. Os testes do próprio projeto não entram na imagem.
export async function buildProjectImage({source,commitSha,baseImage},{runDocker=dockerCommand,libraries=provisionTestLibraries}={}) {
  ensure(/^[a-f0-9]{40}$/.test(commitSha ?? ''),'Project commit required');
  ensure(immutableImage(baseImage),'Pinned base image required');
  ensure(await exists(join(source,'pom.xml')),'Only single-module Maven projects are supported');
  ensure(await exists(join(source,'src/main/java')),'Project without src/main/java');
  const context=await mkdtemp(join(tmpdir(),'tcc-project-image-'));
  const run=async(args,options,message)=>{
    const result=await runDocker(args,options);
    ensure(result.code===0 && !result.terminated,`${message}: ${(result.stderr || result.stdout || '').slice(-2000)}`);
    return result.stdout.trim();
  };
  try {
    await cp(join(source,'pom.xml'),join(context,'pom.xml'));
    await cp(join(source,'src/main/java'),join(context,'sources'),{recursive:true});
    await mkdir(join(context,'resources'));
    if(await exists(join(source,'src/main/resources')))await cp(join(source,'src/main/resources'),join(context,'resources'),{recursive:true});
    await mkdir(join(context,'dependencies'));await mkdir(join(context,'libraries'));
    for(const library of await libraries())await cp(library.path,join(context,'libraries',library.name));
    await cp(fromExecutor('images/Dockerfile.project'),join(context,'Dockerfile'));
    await cp(fromExecutor('runner/run-project.mjs'),join(context,'run-project.mjs'));
    const sources=await hashDirectory(join(context,'sources'));
    ensure(sources.files.some(file=>file.path.endsWith('.java')),'Project without Java sources');

    // O pom de terceiros só roda neste contêiner, sem acesso ao restante da máquina.
    await run(['run','--rm','--cap-drop','ALL','--cap-add','DAC_OVERRIDE','--security-opt','no-new-privileges','--memory','2048m','--pids-limit','512',
      '-v',`${join(context,'pom.xml')}:/project/pom.xml:ro`,'-v',`${join(context,'dependencies')}:/dependencies`,'-v','tcc-maven-cache:/root/.m2','-w','/project',
      MAVEN_IMAGE,'mvn','-q','-B','-ntp','dependency:copy-dependencies','-DincludeScope=runtime','-DoutputDirectory=/dependencies'],
    {timeout:600000,maxBytes:16*1024*1024},'Dependency resolution failed');
    const dependencies=await hashDirectory(join(context,'dependencies'));
    ensure(dependencies.files.every(file=>/^[A-Za-z0-9_.+-]+\.jar$/.test(file.path)),'Unexpected dependency file');

    const identity={commit_sha:commitSha,base_image:baseImage,maven_image:MAVEN_IMAGE,pom_sha256:sha256(await readFile(join(context,'pom.xml'))),
      sources_sha256:sources.sha256,resources_sha256:(await hashDirectory(join(context,'resources'))).sha256,
      dependencies_sha256:dependencies.sha256,libraries_sha256:(await hashDirectory(join(context,'libraries'))).sha256,
      runner_sha256:sha256(await readFile(join(context,'run-project.mjs'))),dockerfile_sha256:sha256(await readFile(join(context,'Dockerfile')))};
    const tag=`tcc-project:${sha256(identity).slice(0,32)}`;
    await run(['build','--network=none','--build-arg',`BASE_IMAGE=${baseImage}`,'--label',`tcc.project.commit=${commitSha}`,
      '--label',`tcc.project.identity=${sha256(identity)}`,'-t',tag,context],{timeout:600000,maxBytes:16*1024*1024},'Project compilation failed');
    const imageId=await run(['image','inspect',tag,'--format','{{.Id}}'],{},'Project image missing');
    ensure(immutableImage(imageId),'Project image without immutable identity');
    return {image_id:imageId,tag,identity,source_files:sources.files,dependencies:dependencies.files};
  }finally{await rm(context,{recursive:true,force:true});}
}
