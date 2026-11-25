import {assert} from '../../research/shared/errors.js';
import {sha256} from '../../../../shared/execution-protocol.js';

const wait=(ms,signal)=>new Promise((resolve,reject)=>{
  const finish=()=>{clearTimeout(timer);signal?.removeEventListener('abort',abort);};
  const abort=()=>{finish();reject(signal.reason);},timer=setTimeout(()=>{finish();resolve();},ms);
  if(signal?.aborted)abort();else signal?.addEventListener('abort',abort,{once:true});
});

export function createProjectExecutorClient({url=process.env.EXECUTOR_URL,token=process.env.EXECUTOR_TOKEN,mode=process.env.EXECUTOR_MODE ?? 'dedicated-vm'}={},
  {fetchImpl=fetch,pollMs=500,imageTimeoutMs=1200000,testTimeoutMs=900000}={}) {
  async function request(path,{method='GET',body,signal}={}) {
    assert(url && token?.length>=32,'Executor não configurado.',503);
    const base=new URL(url),loopback=['127.0.0.1','[::1]'].includes(base.hostname);
    assert(base.protocol==='https:' || (mode==='docker-desktop-dev' && loopback && base.protocol==='http:'),'Executor exige HTTPS; HTTP somente em modo local e loopback.',503);
    const signals=[AbortSignal.timeout(15000),...(signal ? [signal] : [])];
    let response;
    try {
      response=await fetchImpl(new URL(path,base),{method,redirect:'error',signal:AbortSignal.any(signals),
        headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:body && JSON.stringify(body)});
    }catch(error){if(signal?.aborted)throw signal.reason;throw Object.assign(new Error('Executor não acessível.'),{statusCode:503,cause:error});}
    const data=await response.json().catch(()=>({}));
    assert(response.ok,`Executor recusou o pedido (HTTP ${response.status}): ${String(data.error ?? '').slice(0,300)}`,response.status===503 ? 503 : 502);
    return data;
  }
  async function poll(path,done,timeoutMs,signal) {
    const deadline=Date.now()+timeoutMs;
    while(Date.now()<deadline) {
      const record=await request(path,{signal});
      if(done(record))return record;
      await wait(pollMs,signal);
    }
    throw Object.assign(new Error('Executor não concluiu no prazo.'),{statusCode:503});
  }
  return {
    async prepareImage({repositoryUrl,commitSha},{signal}={}) {
      const {id}=await request('/v2/images',{method:'POST',body:{repository_url:repositoryUrl,commit_sha:commitSha},signal});
      const record=await poll(`/v2/images/${id}`,item=>item.status!=='preparing',imageTimeoutMs,signal);
      assert(record.status==='ready',`A imagem do projeto não pôde ser preparada. ${record.error ?? ''}`,422);
      assert(record.commit_sha===commitSha && /^sha256:[a-f0-9]{64}$/.test(record.image?.image_id ?? ''),'Imagem não corresponde ao commit pedido.',502);
      return record.image;
    },
    async runTest({jobId,imageId,className,code,limits},{signal}={}) {
      const body={protocol_version:2,job_id:jobId,image_id:imageId,test:{class_name:className,code,sha256:sha256(code)},...(limits ? {limits} : {})};
      await request('/v2/tests',{method:'POST',body,signal});
      let record;
      try{record=await poll(`/v2/tests/${jobId}`,item=>item.status==='finished',testTimeoutMs,signal);}
      catch(error){await request(`/v2/tests/${jobId}`,{method:'DELETE'}).catch(()=>{});throw error;}
      const result=record.result;
      assert(result && Array.isArray(result.tests),'Resultado do executor inválido.',502);
      // Um reinício do executor não devolve a identidade do teste; qualquer outro resultado precisa trazê-la.
      if(result.status!=='infrastructure_error')assert(result.job_id===jobId && result.image_id===imageId && result.test_sha256===body.test.sha256,'Resultado não corresponde ao teste pedido.',502);
      return result;
    },
  };
}
