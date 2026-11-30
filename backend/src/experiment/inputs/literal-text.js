const MIN_LINE=20,MAX_UNCOVERED=200;
// A comparação ignora espaços, quebras de linha e hífens invisíveis, que mudam com a extração do PDF.
export const comparable=value=>value.normalize('NFC').replace(/[\s­​]+/gu,'');

// O número impresso da página costuma ficar sozinho numa linha e corta textos de mais de uma página.
function pageText({page,text}) {
  return text.split('\n').filter(line=>line.trim()!==String(page)).join('\n');
}

export function checkLiteralText(segments,pages) {
  const byPage=new Map(pages.map(item=>[item.page,comparable(pageText(item))]));
  return segments.map(segment=>{
    if(segment.transcribed)return 'transcribed';
    const text=segment.pages.map(page=>byPage.get(page) ?? '').join('');
    return text.includes(comparable(segment.literal_text)) ? 'found' : 'not_found';
  });
}

// Linhas do documento que não estão em nenhum segmento, para conferência do pesquisador.
export function uncoveredLines(segments,pages) {
  const covered=new Map();
  for(const segment of segments)for(const page of segment.pages)covered.set(page,`${covered.get(page) ?? ''}\u0000${comparable(segment.literal_text)}`);
  const lines=[];let total=0;
  for(const item of pages)for(const line of pageText(item).split('\n')) {
    const value=comparable(line);
    if(value.length<MIN_LINE || (covered.get(item.page) ?? '').includes(value))continue;
    total++;if(lines.length<MAX_UNCOVERED)lines.push({page:item.page,text:line.trim().slice(0,300)});
  }
  return {total,lines};
}
