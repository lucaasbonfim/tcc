import {randomUUID} from 'node:crypto';
import {assert} from '../../research/shared/errors.js';
import {vectorLiteral} from './embeddings.js';
import {splitIdentifiers} from './indexes.js';

// Constante usual da fusão por posição: reduz o peso das diferenças entre as primeiras colocações.
export const RANK_CONSTANT=60;
const CANDIDATES=50;

// Combina as duas listas pela posição, e não pela pontuação, que não é comparável entre elas.
export function fuse(vectorKeys,textKeys,limit,constant=RANK_CONSTANT) {
  const scores=new Map();
  for(const [name,keys] of [['vector_rank',vectorKeys],['text_rank',textKeys]])
    keys.forEach((key,position)=>{
      const item=scores.get(key) ?? {key,vector_rank:null,text_rank:null,score:0};
      item[name]=position+1;item.score+=1/(constant+position+1);scores.set(key,item);
    });
  return [...scores.values()].sort((a,b)=>b.score-a.score || (a.key<b.key ? -1 : 1)).slice(0,limit);
}

export function createSearch({pool,embeddings}) {
  async function textKeys(index,query) {
    const language=index.kind==='code' ? 'simple' : 'portuguese';
    // Qualquer termo da consulta serve; a ordem considera quantos e quão próximos aparecem.
    const terms=(await pool.query('SELECT array_to_string(tsvector_to_array(to_tsvector($1::regconfig,$2)),$3) AS terms',
      [language,index.kind==='code' ? splitIdentifiers(query) : query,' '])).rows[0].terms.split(' ').filter(Boolean);
    if(terms.length===0)return [];
    const expression=terms.map(term=>`'${term.replaceAll("'","''")}'`).join(' | ');
    return (await pool.query(`SELECT key FROM experiment.retrieval_units,to_tsquery('simple',$2) AS q WHERE index_id=$1 AND search @@ q
      ORDER BY ts_rank_cd(search,q,1) DESC,key LIMIT ${CANDIDATES}`,[index.id,expression])).rows.map(row=>row.key);
  }
  return async function search({executionId,indexId,task,query,limit}) {
    assert(Number.isInteger(limit) && limit>0 && limit<=CANDIDATES,'Quantidade de segmentos inválida.',422);
    assert(typeof query==='string' && query.trim(),'Consulta vazia.',422);
    const started=Date.now(),index=(await pool.query('SELECT * FROM experiment.retrieval_indexes WHERE id=$1',[indexId])).rows[0];
    assert(index,'Índice não encontrado.',404);
    const identity=await embeddings.identity();
    assert(identity.digest===index.embedding_digest,'O modelo de embeddings mudou desde a criação do índice.',409);
    const [vector]=await embeddings.embed([query]);
    const byVector=(await pool.query(`SELECT key FROM experiment.retrieval_units WHERE index_id=$1 ORDER BY embedding <=> $2::vector,key LIMIT ${CANDIDATES}`,[indexId,vectorLiteral(vector)])).rows.map(row=>row.key);
    const results=fuse(byVector,await textKeys(index,query),limit);
    const units=new Map((await pool.query('SELECT key,path,symbol,kind,content FROM experiment.retrieval_units WHERE index_id=$1 AND key=ANY($2)',[indexId,results.map(item=>item.key)])).rows.map(row=>[row.key,row]));
    const id=randomUUID();
    await pool.query('INSERT INTO experiment.retrievals(id,execution_id,index_id,task,query,parameters,results,elapsed_ms) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',
      [id,executionId,indexId,task,query,{limit,candidates:CANDIDATES,rank_constant:RANK_CONSTANT,embedding_digest:index.embedding_digest},JSON.stringify(results),Date.now()-started]);
    return {retrieval_id:id,units:results.map(item=>units.get(item.key))};
  };
}
