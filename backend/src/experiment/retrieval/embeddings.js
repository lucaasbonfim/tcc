import {assert} from '../../research/shared/errors.js';

const BATCH=16;
// Representações geradas localmente pelo Ollama. O modelo é identificado também pelo hash, porque
// o mesmo nome pode passar a apontar para outro conteúdo.
export function createEmbeddings({url=process.env.OLLAMA_URL ?? 'http://127.0.0.1:11434',model=process.env.EXPERIMENT_EMBEDDING_MODEL}={},{fetchImpl=fetch}={}) {
  async function request(path,body,timeout=300000) {
    assert(model,'Modelo de embeddings não configurado.',503);
    const base=new URL(url);
    assert(['127.0.0.1','[::1]','localhost'].includes(base.hostname),'O serviço de embeddings deve ser local.',503);
    let response;
    try{response=await fetchImpl(new URL(path,base),{method:body ? 'POST' : 'GET',redirect:'error',signal:AbortSignal.timeout(timeout),headers:{'Content-Type':'application/json'},body:body && JSON.stringify(body)});}
    catch(cause){throw Object.assign(new Error('Serviço de embeddings não acessível.'),{statusCode:503,cause});}
    assert(response.ok,`Serviço de embeddings respondeu HTTP ${response.status}.`,503);
    return response.json();
  }
  return {
    async identity() {
      const [{models},{version}]=await Promise.all([request('/api/tags'),request('/api/version')]);
      const found=models?.find(item=>item.name===model || item.name===`${model}:latest`);
      assert(found?.digest,`Modelo de embeddings não instalado: ${model}.`,503);
      return {model:found.name,digest:found.digest,ollama_version:version};
    },
    async embed(texts) {
      const vectors=[];
      for(let start=0;start<texts.length;start+=BATCH) {
        const batch=texts.slice(start,start+BATCH),{embeddings}=await request('/api/embed',{model,input:batch,truncate:false});
        assert(Array.isArray(embeddings) && embeddings.length===batch.length && embeddings.every(vector=>Array.isArray(vector) && vector.length>0 && vector.every(Number.isFinite)),'Representações inválidas.',502);
        vectors.push(...embeddings);
      }
      assert(vectors.every(vector=>vector.length===vectors[0].length),'Representações com dimensões diferentes.',502);
      return vectors;
    },
  };
}
export const vectorLiteral=vector=>`[${vector.join(',')}]`;
