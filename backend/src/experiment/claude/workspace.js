import {lstat,mkdir,readdir,rm,writeFile} from 'node:fs/promises';
import {dirname,join,resolve,sep} from 'node:path';
import {tmpdir} from 'node:os';
import {assert,uuid} from '../../research/shared/errors.js';
import {sha256} from '../../../../shared/execution-protocol.js';

const PATH=/^(?:[a-z0-9_-]+\/)*[A-Za-z0-9_-]+\.(?:json|md|txt|java|log)$/;
export const DEFAULT_WORKSPACES=process.env.EXPERIMENT_WORKSPACES_DIR || join(tmpdir(),'tcc-experiment');

// O diretório pertence à sessão, porque a retomada depende dele, mas o conteúdo é só o da
// chamada atual: tudo o que não foi preparado para ela é apagado antes.
export function createWorkspaces(root=DEFAULT_WORKSPACES) {
  const base=resolve(root);
  const inside=(directory,path)=>{
    const target=resolve(directory,path);
    assert(target.startsWith(directory+sep),'Caminho fora do diretório da chamada.',422);
    return target;
  };
  return {
    async prepare(sessionId,files) {
      uuid(sessionId);
      const directory=inside(base,join('sessions',sessionId)),manifest=[],seen=new Set();
      for(const {path,content} of files) {
        assert(PATH.test(path ?? '') && !seen.has(path),`Arquivo de entrada inválido: ${path}`,422);
        assert(typeof content==='string' && content.length>0,`Arquivo de entrada vazio: ${path}`,422);
        seen.add(path);manifest.push({path,bytes:Buffer.byteLength(content),sha256:sha256(content)});
      }
      await mkdir(directory,{recursive:true,mode:0o700});
      assert(!(await lstat(directory)).isSymbolicLink(),'Diretório da chamada inválido.',500);
      for(const name of await readdir(directory))await rm(join(directory,name),{recursive:true,force:true,maxRetries:3});
      for(const {path,content} of files) {
        const target=inside(directory,path);
        await mkdir(dirname(target),{recursive:true});await writeFile(target,content,{flag:'wx'});
      }
      return {directory,manifest:manifest.sort((a,b)=>a.path.localeCompare(b.path))};
    },
    // Instruções ficam fora do diretório da chamada e são identificadas pelo conteúdo.
    async instructions(content) {
      assert(typeof content==='string' && content.trim().length>0,'Instruções obrigatórias.',422);
      const hash=sha256(content),file=inside(base,join('instructions',`${hash}.txt`));
      await mkdir(dirname(file),{recursive:true,mode:0o700});
      await writeFile(file,content);
      return {file,sha256:hash};
    },
    async remove(sessionId) {
      uuid(sessionId);
      await rm(inside(base,join('sessions',sessionId)),{recursive:true,force:true,maxRetries:3});
    },
  };
}
