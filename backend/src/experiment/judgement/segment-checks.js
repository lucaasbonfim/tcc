import {createHash} from 'node:crypto';
import {assert,transaction} from '../../research/shared/errors.js';
import {buildWorkbook,readAnswers} from './workbook.js';
import {shuffle} from './shuffle.js';

const info=(key,header,width)=>({key,header,kind:'info',width}),yesNo=(key,header)=>({key,header,kind:'answer',width:20,options:['Sim','Não'],missing:`AND({item}<>"",{${key}}="")`});
const QUESTIONS=['fiel','limites','origem'];
const columns=[info('item','Segmento',14),info('original','Identificador original',18),info('tipo','Tipo',18),info('paginas','Páginas',10),info('texto','Texto registrado',80),
  yesNo('fiel','Texto fiel ao documento?'),yesNo('limites','Limites corretos?'),yesNo('origem','Identificador, tipo e páginas corretos?'),
  {key:'observacao',header:'O que está errado',kind:'answer',width:50,missing:'AND(OR({fiel}="Não",{limites}="Não",{origem}="Não"),{observacao}="")'}];
const rules=a=>[...QUESTIONS.filter(key=>a[key]===null).map(key=>`falta "${columns.find(column=>column.key===key).header}"`),...(QUESTIONS.some(key=>a[key]==='Não') && a.observacao===null ? ['descreva o que está errado'] : [])];
export const rejected=answers=>Object.entries(answers ?? {}).filter(([,value])=>QUESTIONS.some(key=>value[key]==='Não')).map(([segment,value])=>({segment,...value}));

// Problema da especificação não é erro de segmentação: a conferência compara com o documento, e não o corrige.
export function createSegmentCheckService({pool,store,random}) {
  async function load(projectId,setId,db=pool) {
    const set=(await db.query('SELECT id,status FROM experiment.segment_sets WHERE id=$1 AND project_id=$2',[setId,projectId])).rows[0];
    assert(set,'Conjunto de segmentos não encontrado.',404);
    return {set,check:(await db.query('SELECT * FROM experiment.segment_checks WHERE set_id=$1',[setId])).rows[0]};
  }
  async function spec({set,check}) {
    assert(check,'Sorteie a amostra primeiro.',404);
    const segments=(await pool.query('SELECT internal_id,original_id,kind,pages,literal_text FROM experiment.segments WHERE set_id=$1 AND internal_id=ANY($2) ORDER BY position',[set.id,check.segments])).rows;
    return {title:'Conferência da amostra de segmentos',instructions:'Compare cada linha com as páginas indicadas do documento de requisitos e responda nas colunas verdes. Erros, omissões e ambiguidades do próprio documento devem ser mantidos e não contam como erro do segmento.',columns,
      rows:segments.map(item=>({item:item.internal_id,original:item.original_id,tipo:item.kind,paginas:item.pages.join(', '),texto:item.literal_text})),control:{tipo:'segmentos',conjunto:set.id}};
  }
  const summary=({check})=>check ? {segments:check.segments,population:check.population,created_at:check.created_at,answered_at:check.answered_at,rejected:rejected(check.answers)} : null;
  return {
    status:async(projectId,setId)=>summary(await load(projectId,setId)),
    async create(projectId,setId,{sample}) {
      return transaction(pool,async db=>{
        const status=(await db.query('SELECT status FROM experiment.segment_sets WHERE id=$1 AND project_id=$2 FOR UPDATE',[setId,projectId])).rows[0]?.status;
        assert(status,'Conjunto de segmentos não encontrado.',404);assert(status==='draft','Conjunto congelado não pode ser alterado.',409);
        assert(!(await load(projectId,setId,db)).check,'A amostra já foi sorteada.',409);
        const all=(await db.query('SELECT internal_id FROM experiment.segments WHERE set_id=$1 ORDER BY position',[setId])).rows.map(row=>row.internal_id);
        assert(Number.isInteger(sample) && sample>0 && sample<=all.length,`Informe de 1 a ${all.length} segmentos.`,422);
        await db.query('INSERT INTO experiment.segment_checks(set_id,segments,population) VALUES($1,$2,$3)',[setId,shuffle(all,random).slice(0,sample),all.length]);
        return summary(await load(projectId,setId,db));
      });
    },
    async workbook(projectId,setId){return buildWorkbook(await spec(await load(projectId,setId)));},
    async importAnswers(projectId,setId,buffer) {
      const data=await load(projectId,setId),answers=await readAnswers(buffer,{...await spec(data),rules});
      assert(!data.check.answers,'A conferência já foi importada.',409);
      const file={...await store.put(buffer,'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'),sha256:createHash('sha256').update(buffer).digest('hex')};
      await pool.query('UPDATE experiment.segment_checks SET answers=$2,file=$3,answered_at=now() WHERE set_id=$1',[setId,Object.fromEntries(answers),file]);
      return summary(await load(projectId,setId));
    },
  };
}
