import {randomUUID} from 'node:crypto';
import {assert,text,transaction} from '../../research/shared/errors.js';
import {parseSegmentsFile} from './segments-file.js';
import {checkLiteralText,uncoveredLines} from './literal-text.js';

export function createSegmentSetService({pool,store}) {
  async function setRow(projectId,setId,db=pool,lock=false) {
    const row=(await db.query(`SELECT * FROM experiment.segment_sets WHERE id=$1 AND project_id=$2 ${lock ? 'FOR UPDATE' : ''}`,[setId,projectId])).rows[0];
    assert(row,'Conjunto de segmentos não encontrado.',404);
    return row;
  }
  async function detail(projectId,setId,db=pool) {
    const set=await setRow(projectId,setId,db);
    const segments=(await db.query('SELECT * FROM experiment.segments WHERE set_id=$1 ORDER BY position',[setId])).rows;
    return {...set,segments,pending_confirmations:segments.filter(item=>item.text_check==='not_found' && !item.confirmation).length};
  }
  return {
    detail,
    async list(projectId) {
      return (await pool.query(`SELECT s.id,s.version,s.status,s.document_id,d.name AS document_name,d.version AS document_version,s.content_sha256,s.created_at,s.frozen_at,
        (SELECT count(*)::int FROM experiment.segments g WHERE g.set_id=s.id) AS segment_count,
        (SELECT count(*)::int FROM experiment.segments g WHERE g.set_id=s.id AND g.text_check='not_found' AND g.confirmation IS NULL) AS pending_confirmations
        FROM experiment.segment_sets s JOIN research.documents d ON d.id=s.document_id WHERE s.project_id=$1 ORDER BY s.version DESC`,[projectId])).rows;
    },
    async import(projectId,documentId,file) {
      const document=(await pool.query('SELECT id,sha256,page_count,extraction FROM research.documents WHERE id=$1 AND project_id=$2',[documentId,projectId])).rows[0];
      assert(document,'Documento não encontrado.',404);
      const {segments,warnings}=parseSegmentsFile(file,document);
      const {pages}=await store.json(document.extraction);
      const checks=checkLiteralText(segments,pages),uncovered=uncoveredLines(segments,pages);
      const source=await store.put(file);
      try {
        return await transaction(pool,async db=>{
          await db.query('SELECT 1 FROM research.projects WHERE id=$1 FOR UPDATE',[projectId]);
          const version=(await db.query('SELECT COALESCE(max(version),0)+1 AS n FROM experiment.segment_sets WHERE project_id=$1',[projectId])).rows[0].n,setId=randomUUID();
          await db.query('INSERT INTO experiment.segment_sets(id,project_id,document_id,version,source,warnings,uncovered) VALUES($1,$2,$3,$4,$5,$6,$7)',
            [setId,projectId,documentId,version,source,JSON.stringify(warnings),uncovered]);
          for(const [index,segment] of segments.entries())
            await db.query(`INSERT INTO experiment.segments(id,set_id,position,internal_id,original_id,kind,pages,literal_text,transcribed,text_check)
              VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,[randomUUID(),setId,index+1,segment.internal_id,segment.original_id,segment.kind,segment.pages,
              segment.literal_text,segment.transcribed,checks[index]]);
          return detail(projectId,setId,db);
        });
      }catch(error){await store.remove(source);throw error;}
    },
    // Só para texto que a extração não localizou: registra por que o pesquisador o considera literal.
    async confirm(projectId,setId,internalId,input) {
      const justification=text(input.justification,'Justificativa',2000,true);
      return transaction(pool,async db=>{
        const set=await setRow(projectId,setId,db,true);
        assert(set.status==='draft','Conjunto congelado não pode ser alterado.',409);
        const segment=(await db.query('SELECT * FROM experiment.segments WHERE set_id=$1 AND internal_id=$2',[setId,internalId])).rows[0];
        assert(segment,'Segmento não encontrado.',404);
        assert(segment.text_check==='not_found','Este segmento não exige confirmação.',409);
        await db.query('UPDATE experiment.segments SET confirmation=$2,confirmed_at=now() WHERE id=$1',[segment.id,justification]);
        return detail(projectId,setId,db);
      });
    },
  };
}
