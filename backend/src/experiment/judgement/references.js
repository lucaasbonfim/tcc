import {createHash,randomUUID} from 'node:crypto';
import {assert,transaction} from '../../research/shared/errors.js';
import {FINDING_TYPES} from '../agents/contracts.js';
import {buildWorkbook,readAnswers} from './workbook.js';

const LINES=150,ids=value=>(value ?? '').split(/[\s,;]+/).filter(Boolean);
const missing=key=>`AND({preenchido}="Sim",{${key}}="")`;
const answer=(key,header,extra={})=>({key,header,kind:'answer',...extra});
const common=[{key:'item',header:'Código',kind:'info',width:10},answer('preenchido','Usar esta linha?',{width:14,options:['Sim']})];

// Modelos do gabarito. O código da linha vira o identificador do item: P01 (problema) e V01 (divergência).
export const REFERENCE_KINDS=Object.freeze({
  requirements:{prefix:'P',title:'Gabarito de problemas nos requisitos (QP1)',instructions:'Marque "Sim" e preencha uma linha por problema. Em "Segmentos", liste os identificadores internos separados por vírgula. Cada avaliador preenche sozinho o seu arquivo; depois da discussão, preencha um arquivo com a versão consolidada e registre esse arquivo na aplicação antes das execuções.',
    columns:()=>[...common,answer('tipo_problema','Tipo de problema',{options:[...FINDING_TYPES],missing:missing('tipo_problema')}),answer('segmentos','Segmentos',{missing:missing('segmentos')}),
      answer('trechos','Trechos',{width:45,missing:missing('trechos')}),answer('justificativa','Justificativa',{width:45,missing:missing('justificativa')})],required:['tipo_problema','segmentos','trechos','justificativa']},
  divergences:{prefix:'V',title:'Gabarito de divergências (QP4)',instructions:'Marque "Sim" e preencha uma linha por divergência. Em "Origem", diga se ela já existia no projeto ou se é um defeito inserido; no segundo caso, informe o identificador do defeito e o commit da versão modificada.',
    columns:({rules})=>[...common,answer('origem','Origem',{options:['original','defeito_inserido'],missing:missing('origem')}),answer('id_regra','Regra',{options:rules,missing:missing('id_regra')}),
      answer('segmentos','Segmentos',{missing:missing('segmentos')}),answer('comportamento_esperado','Comportamento esperado',{width:40,missing:missing('comportamento_esperado')}),
      answer('comportamento_observado','Comportamento observado',{width:40,missing:missing('comportamento_observado')}),answer('evidencias','Evidências',{width:45,missing:missing('evidencias')}),
      answer('id_defeito','Identificador do defeito',{missing:'AND({origem}="defeito_inserido",{id_defeito}="")'}),answer('commit','Commit da versão modificada',{missing:'AND({origem}="defeito_inserido",{commit}="")'})],
    required:['origem','id_regra','segmentos','comportamento_esperado','comportamento_observado','evidencias']},
});
const fileHash=buffer=>createHash('sha256').update(buffer).digest('hex');

export function createReferenceService({pool}) {
  async function context(projectId,segmentSetId) {
    const set=(await pool.query("SELECT id,status,content_sha256 FROM experiment.segment_sets WHERE id=$1 AND project_id=$2",[segmentSetId,projectId])).rows[0];
    assert(set,'Conjunto de segmentos não encontrado.',404);assert(set.status==='frozen','O gabarito usa um conjunto de segmentos congelado.',409);
    const segments=(await pool.query('SELECT internal_id FROM experiment.segments WHERE set_id=$1',[set.id])).rows.map(row=>row.internal_id);
    const rules=(await pool.query('SELECT code FROM experiment.rules WHERE set_id=$1 ORDER BY position',[set.id])).rows.map(row=>row.code);
    return {set,segments:new Set(segments),rules};
  }
  function template(kind,{set,rules}) {
    const definition=REFERENCE_KINDS[kind];assert(definition,'Tipo de gabarito desconhecido.',404);
    const rows=Array.from({length:LINES},(_,index)=>({item:`${definition.prefix}${String(index+1).padStart(2,'0')}`}));
    return {definition,title:definition.title,instructions:definition.instructions,columns:definition.columns({rules}),rows,control:{tipo:`gabarito:${kind}`,segmentos:set.content_sha256}};
  }
  // Confere o arquivo inteiro e devolve as linhas usadas.
  async function validate(spec,situation,buffer) {
    const rules=answers=>{
      if(answers.preenchido===null)return Object.values(answers).some(value=>value!==null) ? ['linha preenchida sem marcar "Sim"'] : [];
      const problems=spec.definition.required.filter(key=>answers[key]===null).map(key=>`falta "${spec.columns.find(column=>column.key===key).header}"`);
      problems.push(...ids(answers.segmentos).filter(id=>!situation.segments.has(id)).map(id=>`segmento inexistente: ${id}`));
      if(answers.origem==='defeito_inserido' && (!answers.id_defeito || !/^[a-f0-9]{40}$/.test(answers.commit ?? '')))problems.push('defeito inserido exige identificador e commit completo');
      return problems;
    };
    const answers=[...await readAnswers(buffer,{...spec,rules})].filter(([,value])=>value.preenchido==='Sim');
    assert(answers.length>0,'Gabarito vazio.',422);
    return answers;
  }
  return {
    async template(projectId,kind,segmentSetId){return buildWorkbook(template(kind,await context(projectId,segmentSetId)));},
    async status(projectId) {
      return (await pool.query(`SELECT c.kind,c.sha256,c.registered_at,(SELECT count(*)::int FROM experiment.reference_items i WHERE i.commitment_id=c.id) AS items,
        (SELECT min(imported_at) FROM experiment.reference_items i WHERE i.commitment_id=c.id) AS imported_at FROM experiment.reference_commitments c WHERE c.project_id=$1 ORDER BY c.kind`,[projectId])).rows;
    },
    // Antes das execuções: confere o arquivo, para que um erro ainda possa ser corrigido, e guarda só a impressão
    // digital dele. O conteúdo não é gravado.
    async commit(projectId,kind,segmentSetId,buffer) {
      const situation=await context(projectId,segmentSetId);
      await validate(template(kind,situation),situation,buffer);
      return transaction(pool,async db=>{
        await db.query('SELECT 1 FROM research.projects WHERE id=$1 FOR UPDATE',[projectId]);
        const started=(await db.query("SELECT count(*)::int AS n FROM experiment.executions WHERE project_id=$1 AND started_at IS NOT NULL",[projectId])).rows[0].n;
        assert(started===0,'O gabarito precisa ser fechado antes da primeira execução do projeto.',409);
        assert((await db.query('SELECT 1 FROM experiment.reference_commitments WHERE project_id=$1 AND kind=$2',[projectId,kind])).rows.length===0,'O gabarito deste tipo já foi fechado.',409);
        return (await db.query('INSERT INTO experiment.reference_commitments(id,project_id,kind,sha256) VALUES($1,$2,$3,$4) RETURNING kind,sha256,registered_at',[randomUUID(),projectId,kind,fileHash(buffer)])).rows[0];
      });
    },
    // Depois das execuções: o conteúdo só entra se for exatamente o arquivo fechado.
    async import(projectId,kind,segmentSetId,buffer) {
      const situation=await context(projectId,segmentSetId),spec=template(kind,situation);
      const commitment=(await pool.query('SELECT * FROM experiment.reference_commitments WHERE project_id=$1 AND kind=$2',[projectId,kind])).rows[0];
      assert(commitment,'Feche o gabarito antes de importá-lo.',409);
      assert(Buffer.isBuffer(buffer) && fileHash(buffer)===commitment.sha256,'O arquivo não é o que foi fechado antes das execuções.',422);
      const answers=await validate(spec,situation,buffer);
      return transaction(pool,async db=>{
        await db.query('SELECT 1 FROM research.projects WHERE id=$1 FOR UPDATE',[projectId]);
        const open=(await db.query("SELECT count(*)::int AS n FROM experiment.executions WHERE project_id=$1 AND status IN ('pending','running','paused')",[projectId])).rows[0].n;
        const done=(await db.query("SELECT count(*)::int AS n FROM experiment.executions WHERE project_id=$1 AND status='completed'",[projectId])).rows[0].n;
        assert(open===0 && done>0,'O gabarito só é importado depois de encerradas todas as execuções do projeto.',409);
        assert((await db.query('SELECT 1 FROM experiment.reference_items WHERE commitment_id=$1',[commitment.id])).rows.length===0,'O gabarito já foi importado.',409);
        for(const [index,[code,{preenchido:_,...content}]] of answers.entries())
          await db.query('INSERT INTO experiment.reference_items(commitment_id,code,position,content) VALUES($1,$2,$3,$4)',[commitment.id,code,index+1,{...content,segmentos:ids(content.segmentos)}]);
        return {kind,items:answers.length};
      });
    },
    items:async(projectId,kind)=>(await pool.query(`SELECT i.code,i.content FROM experiment.reference_items i JOIN experiment.reference_commitments c ON c.id=i.commitment_id
      WHERE c.project_id=$1 AND c.kind=$2 ORDER BY i.position`,[projectId,kind])).rows,
  };
}
