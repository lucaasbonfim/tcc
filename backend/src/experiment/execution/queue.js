// Uma execução por vez, na ordem de criação: duas ao mesmo tempo disputariam a cota da assinatura
// e mudariam os tempos medidos. A trava é da sessão do banco e cai junto com o processo.
const LOCK='experiment:queue/v1';

export function createQueue({pool,run,pauses,now=()=>Date.now()}) {
  // Próxima execução: primeiro a que já começou, inclusive pausada cujo prazo passou.
  async function next() {
    const row=(await pool.query(`SELECT id,status,resume_after FROM experiment.executions WHERE status IN ('running','paused','pending')
      ORDER BY CASE status WHEN 'pending' THEN 1 ELSE 0 END,queue_position LIMIT 1`)).rows[0];
    if(!row)return null;
    if(row.status==='paused') {
      if(row.resume_after && Date.parse(row.resume_after)>now())return null;
      await pauses.resume(row.id);
    }
    return row.id;
  }
  return {
    next,
    async processOne({signal}={}) {
      const connection=await pool.connect();let locked=false;
      try {
        locked=(await connection.query('SELECT pg_try_advisory_lock(hashtext($1)) AS ok',[LOCK])).rows[0].ok;
        if(!locked)return null;
        const id=await next();if(!id)return null;
        // Acompanha o cancelamento pedido enquanto uma chamada longa está em andamento.
        const controller=new AbortController(),abort=()=>controller.abort(signal.reason);
        if(signal?.aborted)abort();else signal?.addEventListener('abort',abort,{once:true});
        const watch=setInterval(()=>pool.query('SELECT status FROM experiment.executions WHERE id=$1',[id])
          .then(({rows})=>{if(rows[0]?.status==='cancelled')controller.abort(new Error('Execução cancelada.'));}).catch(()=>{}),3000);
        try{await run(id,{signal:controller.signal});return {id,outcome:'completed'};}
        catch(error){return {id,outcome:'interrupted',error:error.message};}
        finally{clearInterval(watch);signal?.removeEventListener('abort',abort);}
      }finally{
        if(locked)await connection.query('SELECT pg_advisory_unlock(hashtext($1))',[LOCK]).catch(()=>{});
        connection.release();
      }
    },
    // Retoma do último passo concluído uma execução que parou por falha, sem refazer o que já foi feito.
    async retry(id) {
      const updated=await pool.query("UPDATE experiment.executions SET status='running',status_reason=NULL,finished_at=NULL WHERE id=$1 AND status='failed' RETURNING id",[id]);
      return updated.rows.length===1;
    },
    // Uma execução com falha também pode ser cancelada, para ser refeita do início; o motivo da falha é mantido.
    async cancel(id) {
      const updated=await pool.query(`WITH closed AS (UPDATE experiment.execution_pauses SET finished_at=now() WHERE execution_id=$1 AND finished_at IS NULL)
        UPDATE experiment.executions SET status='cancelled',resume_after=NULL,finished_at=CASE WHEN status='failed' THEN finished_at ELSE now() END,
          status_reason=CASE WHEN status='failed' THEN concat('Cancelada pelo pesquisador depois da falha: ',status_reason) ELSE 'Cancelada pelo pesquisador.' END
        WHERE id=$1 AND status IN ('pending','running','paused','failed') RETURNING id`,[id]);
      return updated.rows.length===1;
    },
  };
}
