import {randomUUID} from 'node:crypto';
import {readFile,readdir} from 'node:fs/promises';
import {join,sep} from 'node:path';
import {sha256} from '../../../../shared/execution-protocol.js';
import {withProjectSource} from '../../../../shared/project-source.js';
import {assert,transaction} from '../../research/shared/errors.js';
import {javaUnits,UNIT_FORMAT} from './java-units.js';
import {vectorLiteral} from './embeddings.js';

const MAX_FILE=500000;
// Identificadores de código são separados em palavras para a busca textual: buscarCursoPorId -> buscar Curso Por Id.
export const splitIdentifiers=text=>`${text} ${text.replace(/([a-z0-9])([A-Z])/g,'$1 $2').replace(/[_.$#/]+/g,' ')}`;

// O código não tem acentos e os requisitos têm. A mesma preparação vale para o índice e a consulta,
// e o dicionário do português descarta palavras comuns e reduz as demais ao radical.
export const SEARCH_LANGUAGE='portuguese';
export const searchableText=(text,kind)=>(kind==='code' ? splitIdentifiers(text) : text).normalize('NFD').replace(/\p{M}+/gu,'');

// Só o código principal do projeto. Os testes que ele já traz ficam fora da base dos agentes.
export async function projectUnits(directory) {
  const root=join(directory,'src/main/java'),units=[];
  for(const entry of (await readdir(root,{recursive:true,withFileTypes:true})).filter(item=>item.isFile() && item.name.endsWith('.java'))) {
    const file=join(entry.parentPath ?? entry.path,entry.name),path=`src/main/java/${file.slice(root.length+1).split(sep).join('/')}`,source=await readFile(file,'utf8');
    assert(source.length<=MAX_FILE,`Arquivo muito grande para indexar: ${path}`,422);
    units.push(...javaUnits(path,source));
  }
  assert(units.length>0,'Projeto sem código Java em src/main/java.',422);
  return units.sort((a,b)=>a.key<b.key ? -1 : 1);
}

export function createRetrievalIndexes({pool,embeddings,withSource=withProjectSource}) {
  // Os segmentos de requisitos são importados prontos e têm sempre o formato 1.
  const format=kind=>kind==='code' ? UNIT_FORMAT : 1;
  async function existing(kind,column,id,digest) {
    return (await pool.query(`SELECT * FROM experiment.retrieval_indexes WHERE ${column}=$1 AND embedding_digest=$2 AND unit_format=$3`,[id,digest,format(kind)])).rows[0];
  }
  async function build({kind,column,id,units,identity}) {
    const started=Date.now();
    const vectors=await embeddings.embed(units.map(unit=>kind==='code' ? `${unit.path}\n${unit.symbol}\n${unit.content}` : unit.content));
    return transaction(pool,async db=>{
      const index=(await db.query(`INSERT INTO experiment.retrieval_indexes(id,kind,${column},embedding_model,embedding_digest,dimensions,content_sha256,unit_count,elapsed_ms,unit_format)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,[randomUUID(),kind,id,identity.model,identity.digest,vectors[0].length,
        sha256(units.map(({key,content})=>({key,content}))),units.length,Date.now()-started,format(kind)])).rows[0];
      for(const [position,unit] of units.entries())
        await db.query(`INSERT INTO experiment.retrieval_units(index_id,key,path,symbol,kind,content,search,embedding) VALUES($1,$2,$3,$4,$5,$6,to_tsvector($7::regconfig,$8),$9::vector)`,
          [index.id,unit.key,unit.path ?? null,unit.symbol,unit.kind,unit.content,SEARCH_LANGUAGE,searchableText(`${unit.symbol} ${unit.content}`,kind),vectorLiteral(vectors[position])]);
      return index;
    });
  }
  return {
    async requirements(setId) {
      const set=(await pool.query('SELECT status FROM experiment.segment_sets WHERE id=$1',[setId])).rows[0];
      assert(set?.status==='frozen','Só um conjunto congelado pode ser indexado.',409);
      const identity=await embeddings.identity(),found=await existing('requirements','segment_set_id',setId,identity.digest);
      if(found)return found;
      const segments=(await pool.query('SELECT internal_id,original_id,literal_text FROM experiment.segments WHERE set_id=$1 ORDER BY internal_id',[setId])).rows;
      const units=segments.map(row=>({key:row.internal_id,symbol:[row.internal_id,row.original_id].filter(Boolean).join(' '),kind:'segment',content:row.literal_text}));
      return build({kind:'requirements',column:'segment_set_id',id:setId,units,identity});
    },
    async code(versionId) {
      const version=(await pool.query('SELECT repository_url,commit_sha FROM research.code_versions WHERE id=$1',[versionId])).rows[0];
      assert(version,'Versão do código não encontrada.',404);
      const identity=await embeddings.identity(),found=await existing('code','code_version_id',versionId,identity.digest);
      if(found)return found;
      const units=await withSource({repositoryUrl:version.repository_url,commitSha:version.commit_sha},projectUnits);
      return build({kind:'code',column:'code_version_id',id:versionId,units,identity});
    },
  };
}
