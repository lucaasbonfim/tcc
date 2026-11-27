// Divide um arquivo Java em unidades de recuperação, sem alterar o texto: uma classe pequena é
// uma unidade; uma classe grande vira uma unidade com cabeçalho e campos e uma por método.
// A unidade de cada tipo de primeiro nível começa com o package e os imports do arquivo: sem eles,
// quem lê a unidade não sabe em que pacote estão os tipos que ela usa.
const WHOLE_CLASS=4000;
// Muda quando o conteúdo das unidades muda, para que um índice antigo não seja reaproveitado.
// 1: só o tipo; 2: package e imports do arquivo no início da unidade de cada tipo de primeiro nível.
export const UNIT_FORMAT=2;
const TYPE=/\b(class|interface|enum|record|@interface)\s+([A-Za-z_$][\w$]*)/;

// Cópia do texto com comentários e literais trocados por espaços, para que chaves e parênteses
// dentro deles não confundam a divisão. As posições continuam as mesmas.
// Com `literals: false`, só os comentários são apagados.
export function maskJava(source,{literals=true}={}) {
  let out='',i=0;
  const blank=end=>{out+=source.slice(i,end).replace(/[^\n]/g,' ');i=end;};
  const literal=end=>{if(literals)blank(end);else{out+=source.slice(i,end);i=end;}};
  const closing=(mark,from)=>{const at=source.indexOf(mark,from);return at<0 ? source.length : at+mark.length;};
  while(i<source.length) {
    if(source.startsWith('//',i)){const end=source.indexOf('\n',i);blank(end<0 ? source.length : end);}
    else if(source.startsWith('/*',i))blank(closing('*/',i+2));
    else if(source.startsWith('"""',i)) {
      let end=i+3;
      while(end<source.length && !source.startsWith('"""',end))end+=source[end]==='\\' ? 2 : 1;
      literal(Math.min(source.length,end+3));
    }else if(source[i]==='"' || source[i]==="'") {
      const quote=source[i];let end=i+1;
      while(end<source.length && source[end]!==quote && source[end]!=='\n')end+=source[end]==='\\' ? 2 : 1;
      literal(Math.min(source.length,end+1));
    }else out+=source[i++];
  }
  return out;
}

function closingBrace(mask,open,limit) {
  for(let depth=0,i=open;i<limit;i++) {
    if(mask[i]==='{')depth++;
    else if(mask[i]==='}' && --depth===0)return i;
  }
  return -1;
}

// Há atribuição fora de parênteses? Distingue um campo de um método com anotação de parâmetros.
function assigns(head) {
  let depth=0;
  for(let i=0;i<head.length;i++) {
    if(head[i]==='(')depth++;else if(head[i]===')')depth--;
    else if(head[i]==='=' && depth===0)return true;
  }
  return false;
}
// Nome antes da última lista de parâmetros: as anteriores são de anotações.
function methodName(head) {
  const last=head.lastIndexOf(')');
  for(let depth=0,i=last;i>=0;i--) {
    if(head[i]===')')depth++;
    else if(head[i]==='(' && --depth===0)return head.slice(0,i).match(/([A-Za-z_$][\w$]*)\s*$/)?.[1] ?? null;
  }
  return null;
}

// Membros no primeiro nível de um corpo. O início inclui anotações e comentários anteriores.
function members(mask,from,to) {
  const found=[];let start=from,parentheses=0;
  for(let i=from;i<to;i++) {
    if(mask[i]==='(')parentheses++;else if(mask[i]===')')parentheses--;
    else if(parentheses>0)continue;
    else if(mask[i]===';'){found.push({start,end:i+1,open:-1});start=i+1;}
    else if(mask[i]==='{') {
      const close=closingBrace(mask,i,to);if(close<0)return null;
      let end=close+1;
      // Campo iniciado com bloco ou classe anônima termina no ponto e vírgula.
      if(assigns(mask.slice(start,i))) {const semicolon=mask.indexOf(';',close);if(semicolon>=0 && semicolon<to)end=semicolon+1;}
      found.push({start,end,open:i,field:end!==close+1});start=end;i=end-1;
    }
  }
  return found;
}

const trimRange=(source,start,end)=>{
  while(start<end && /\s/.test(source[start]))start++;
  while(end>start && /\s/.test(source[end-1]))end--;
  return [start,end];
};

export function javaUnits(path,source) {
  const mask=maskJava(source),units=[],all=members(mask,0,mask.length) ?? [];
  const header=all.filter(member=>member.open<0 && /^\s*(package|import)\b/.test(mask.slice(member.start,member.end)))
    .map(member=>source.slice(...trimRange(mask,member.start,member.end))).join('\n');
  const withHeader=(outer,text)=>!outer && header ? `${header}\n\n${text}` : text;
  const add=(kind,symbol,text)=>{if(text.trim())units.push({key:`${path}#${symbol}`,path,kind,symbol,content:text});};
  function type(start,end,open,outer) {
    const declaration=mask.slice(start,open).match(TYPE);if(!declaration)return false;
    const name=outer ? `${outer}.${declaration[2]}` : declaration[2],[from,to]=trimRange(source,start,end),close=end-1;
    if(to-from<=WHOLE_CLASS){add('class',name,withHeader(outer,source.slice(from,to)));return true;}
    const list=members(mask,open+1,close);if(!list)return false;
    const kept=[],names=new Map();let cursor=from;
    for(const member of list) {
      const head=member.open>=0 ? mask.slice(member.start,member.open) : '';
      const isType=member.open>=0 && !member.field && TYPE.test(head);
      const method=member.open>=0 && !member.field && !isType ? methodName(head) : null;
      if(!isType && !method)continue;
      const [memberFrom,memberTo]=trimRange(source,member.start,member.end);
      kept.push(source.slice(cursor,memberFrom));cursor=memberTo;
      if(isType && type(member.start,member.end,member.open,name))continue;
      const base=method ? `${name}.${method}` : `${name}.${declaration[2]}`,count=(names.get(base) ?? 0)+1;
      names.set(base,count);add('method',count>1 ? `${base}(${count})` : base,source.slice(memberFrom,memberTo));
    }
    kept.push(source.slice(cursor,to));
    add('class',name,withHeader(outer,kept.join('').replace(/\n\s*\n\s*\n+/g,'\n\n')));
    return true;
  }
  const top=all.filter(member=>member.open>=0 && TYPE.test(mask.slice(member.start,member.open)));
  const parsed=top.length>0 && top.every(member=>type(member.start,member.end,member.open,''));
  if(!parsed){units.length=0;add('file',path.split('/').pop(),source);}
  return units;
}
