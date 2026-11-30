import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {basename,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {ensure,sha256} from '../../shared/execution-protocol.js';

const MAX_BYTES=16*1024*1024;
export const LIBRARIES_LOCK=fileURLToPath(new URL('../images/java-test-libraries.json',import.meta.url));
export const LIBRARIES_DIRECTORY=fileURLToPath(new URL('../vendor/java-test',import.meta.url));

// O Mockito usado nos testes é o mesmo para todos os projetos e configurações.
export async function provisionTestLibraries({lockFile=LIBRARIES_LOCK,directory=LIBRARIES_DIRECTORY,fetchImpl=fetch}={}) {
  const lock=JSON.parse(await readFile(lockFile,'utf8')),files=[];
  await mkdir(directory,{recursive:true});
  for(const library of lock.libraries) {
    const name=basename(library.path),target=join(directory,name);
    let bytes=null;
    try{bytes=await readFile(target);}catch(error){if(error.code!=='ENOENT')throw error;}
    if(!bytes || sha256(bytes)!==library.sha256) {
      const response=await fetchImpl(lock.repository+library.path,{redirect:'error',signal:AbortSignal.timeout(60000)});
      ensure(response.ok,`Test library unavailable: ${name}`);
      const chunks=[];let size=0;
      for await(const chunk of response.body){size+=chunk.length;ensure(size<=MAX_BYTES,`Test library too large: ${name}`);chunks.push(Buffer.from(chunk));}
      bytes=Buffer.concat(chunks);
      ensure(sha256(bytes)===library.sha256,`Test library checksum mismatch: ${name}`);
      await writeFile(target,bytes);
    }
    files.push({name,path:target,sha256:library.sha256});
  }
  return files;
}
