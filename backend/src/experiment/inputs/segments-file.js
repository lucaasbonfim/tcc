import {assert} from '../../research/shared/errors.js';

export const SEGMENTS_FORMAT='1';
const MAX_SEGMENTS=2000,MAX_TEXT=20000,MAX_ERRORS=30;
const HEX=/^[a-f0-9]{64}$/,INTERNAL_ID=/^[A-Z0-9]{2,20}-S[0-9]{3,5}$/;
const isObject=value=>value!==null && typeof value==='object' && !Array.isArray(value);
const isText=(value,max)=>typeof value==='string' && value.trim().length>0 && value.length<=max;

// O texto não é alterado: erros, ambiguidades e identificadores repetidos do documento são mantidos.
// Atributos que não existem no documento entram como nulos ("não informado").
export function parseSegmentsFile(file,document) {
  const errors=[],fail=(path,message)=>{if(errors.length<MAX_ERRORS)errors.push(`${path}: ${message}`);};
  assert(isObject(file),'Arquivo de segmentos inválido: objeto JSON obrigatório.',422);
  const known=(value,keys,path)=>{for(const key of Object.keys(value))if(!keys.includes(key))fail(`${path}.${key}`,'campo desconhecido');};
  known(file,['versao_formato','documento_sha256','segmentos'],'arquivo');
  if(file.versao_formato!==SEGMENTS_FORMAT)fail('arquivo.versao_formato',`use "${SEGMENTS_FORMAT}"`);
  if(!HEX.test(file.documento_sha256 ?? ''))fail('arquivo.documento_sha256','hash SHA-256 obrigatório');
  else if(file.documento_sha256!==document.sha256)fail('arquivo.documento_sha256','não corresponde ao documento selecionado');
  const list=Array.isArray(file.segmentos) ? file.segmentos : [];
  if(list.length===0 || list.length>MAX_SEGMENTS)fail('arquivo.segmentos',`informe de 1 a ${MAX_SEGMENTS} segmentos`);

  const seen=new Map(),originals=new Map(),segments=[];
  list.slice(0,MAX_SEGMENTS).forEach((item,index)=>{
    const path=`segmentos[${index}]`;
    if(!isObject(item))return fail(path,'objeto obrigatório');
    known(item,['id_interno','id_original','tipo','paginas','texto_literal','transcricao_de_imagem'],path);
    if(!INTERNAL_ID.test(item.id_interno ?? ''))fail(`${path}.id_interno`,'use o formato PROJETO-S001');
    else if(seen.has(item.id_interno))fail(`${path}.id_interno`,`repetido (também em segmentos[${seen.get(item.id_interno)}])`);
    else seen.set(item.id_interno,index);
    for(const [key,max] of [['id_original',80],['tipo',120]])
      if(item[key]!==null && !isText(item[key],max))fail(`${path}.${key}`,`texto de até ${max} caracteres ou null`);
    const pages=Array.isArray(item.paginas) ? item.paginas : [];
    if(pages.length===0 || pages.length>50 || !pages.every(page=>Number.isInteger(page) && page>=1 && page<=document.page_count) || pages.some((page,i)=>i>0 && page<=pages[i-1]))
      fail(`${path}.paginas`,`liste páginas crescentes entre 1 e ${document.page_count}`);
    if(!isText(item.texto_literal,MAX_TEXT))fail(`${path}.texto_literal`,`texto de até ${MAX_TEXT} caracteres`);
    if(typeof item.transcricao_de_imagem!=='boolean')fail(`${path}.transcricao_de_imagem`,'use true ou false');
    if(typeof item.id_original==='string')originals.set(item.id_original,[...(originals.get(item.id_original) ?? []),item.id_interno]);
    segments.push({internal_id:item.id_interno,original_id:item.id_original ?? null,kind:item.tipo ?? null,pages,literal_text:item.texto_literal,transcribed:item.transcricao_de_imagem});
  });
  assert(errors.length===0,`Arquivo de segmentos recusado.\n${errors.join('\n')}`,422);
  const warnings=[...originals].filter(([,ids])=>ids.length>1).map(([original,ids])=>`Identificador original repetido: ${original} (${ids.join(', ')})`);
  return {segments,warnings};
}
