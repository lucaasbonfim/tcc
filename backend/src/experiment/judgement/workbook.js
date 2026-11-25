import ExcelJS from 'exceljs';
import {assert} from '../../research/shared/errors.js';
import {sha256} from '../../../../shared/execution-protocol.js';

const MAIN='Julgamento',LISTS='Listas',CONTROL='Controle',HEADER_ROW=5,MAX_CELL=32000,MAX_FILE=20*1024*1024;
const letter=index=>{let name='';for(let n=index;n>0;n=Math.floor((n-1)/26))name=String.fromCharCode(65+(n-1)%26)+name;return name;};
const clip=value=>{const text=value===null || value===undefined ? '' : String(value);return text.length<=MAX_CELL ? text : `${text.slice(0,MAX_CELL)}\n[texto cortado pelo limite da planilha]`;};
const normalized=value=>clip(value).replace(/\r\n?/g,'\n').trim();

// `columns`: informações travadas (kind 'info') e respostas editáveis (kind 'answer'), com lista fechada em `options`.
// `missing` é a condição, em fórmula do Excel, que pinta a célula enquanto faltar resposta; {col:chave} vira a célula da coluna.
export async function buildWorkbook({title,instructions,columns,rows,control,reference}) {
  const workbook=new ExcelJS.Workbook(),sheet=workbook.addWorksheet(MAIN,{views:[{state:'frozen',ySplit:HEADER_ROW,xSplit:1}]}),lists=workbook.addWorksheet(LISTS,{state:'veryHidden'});
  const first=HEADER_ROW+1,last=HEADER_ROW+Math.max(rows.length,1),place=key=>letter(columns.findIndex(column=>column.key===key)+1);
  const mainAnswer=columns.find(column=>column.kind==='answer');
  sheet.getCell('A1').value=title;sheet.getCell('A1').font={bold:true,size:14};
  sheet.getCell('A2').value=instructions;sheet.mergeCells(2,1,2,Math.min(columns.length,8));sheet.getCell('A2').alignment={wrapText:true,vertical:'top'};sheet.getRow(2).height=90;
  if(mainAnswer)sheet.getCell('A3').value={formula:`"Julgados: "&COUNTA(${place(mainAnswer.key)}${first}:${place(mainAnswer.key)}${last})&" de ${rows.length}"`,result:`Julgados: 0 de ${rows.length}`};
  columns.forEach((column,index)=>{
    const cell=sheet.getCell(HEADER_ROW,index+1),name=letter(index+1);
    cell.value=column.header;cell.font={bold:true,color:{argb:'FFFFFFFF'}};cell.fill={type:'pattern',pattern:'solid',fgColor:{argb:column.kind==='answer' ? 'FF1F6F54' : 'FF44546A'}};cell.alignment={wrapText:true,vertical:'middle'};
    sheet.getColumn(index+1).width=column.width ?? 24;
    if(column.options) {
      lists.getCell(1,index+1).value=column.key;column.options.forEach((option,position)=>{lists.getCell(position+2,index+1).value=option;});
      for(let row=first;row<=last;row++)sheet.getCell(row,index+1).dataValidation={type:'list',allowBlank:true,formulae:[`${LISTS}!$${name}$2:$${name}$${column.options.length+1}`],
        showErrorMessage:true,errorStyle:'stop',errorTitle:'Valor inválido',error:'Escolha uma das opções da lista.'};
    }
    if(column.missing)sheet.addConditionalFormatting({ref:`${name}${first}:${name}${last}`,rules:[{type:'expression',priority:index+1,formulae:[column.missing.replace(/\{(\w+)\}/g,(_,key)=>`$${place(key)}${first}`)],
      style:{fill:{type:'pattern',pattern:'solid',bgColor:{argb:'FFFFE699'}}}}]});
  });
  rows.forEach((values,position)=>columns.forEach((column,index)=>{
    const cell=sheet.getCell(first+position,index+1);
    if(column.kind!=='answer' || values[column.key]!==undefined)cell.value=clip(values[column.key]);
    cell.alignment={wrapText:true,vertical:'top'};cell.protection={locked:column.kind!=='answer'};
    cell.border={bottom:{style:'thin',color:{argb:'FFD9D9D9'}}};
  }));
  sheet.autoFilter={from:{row:HEADER_ROW,column:1},to:{row:last,column:columns.length}};
  // A proteção evita alteração acidental; a conferência de verdade é feita na importação.
  await sheet.protect('',{selectLockedCells:true,selectUnlockedCells:true,formatColumns:true,formatRows:true,autoFilter:true,spinCount:1000});
  if(reference) {
    const tab=workbook.addWorksheet(reference.name,{views:[{state:'frozen',ySplit:1}]});
    tab.addRow(reference.header).font={bold:true};for(const row of reference.rows)tab.addRow(row.map(clip)).alignment={wrapText:true,vertical:'top'};
    tab.columns.forEach((column,index)=>{column.width=index===0 ? 12 : 45;});
    await tab.protect('',{formatColumns:true,formatRows:true,spinCount:1000});
  }
  const hidden=workbook.addWorksheet(CONTROL,{state:'veryHidden'});
  for(const entry of Object.entries({...control,fingerprint:fingerprint(columns,rows)}))hidden.addRow(entry);
  return Buffer.from(await workbook.xlsx.writeBuffer());
}
// Identifica o conteúdo travado, para perceber planilha alterada ou de outra rodada.
export const fingerprint=(columns,rows)=>sha256(rows.map(row=>Object.fromEntries(columns.filter(column=>column.kind!=='answer').map(column=>[column.key,normalized(row[column.key])]))));

function plain(value) {
  if(value===null || value===undefined)return '';
  if(value instanceof Date)return value.toISOString();
  if(typeof value==='object')return plain(value.richText ? value.richText.map(part=>part.text).join('') : value.text ?? value.result ?? '');
  return String(value);
}
async function open(buffer) {
  assert(Buffer.isBuffer(buffer) && buffer.length>0 && buffer.length<=MAX_FILE && buffer.subarray(0,2).toString()==='PK','Arquivo não é uma planilha .xlsx.',422);
  const workbook=new ExcelJS.Workbook();
  try{await workbook.xlsx.load(buffer);}catch{assert(false,'Planilha não pôde ser lida.',422);}
  return workbook;
}
export async function readControl(buffer) {
  const sheet=(await open(buffer)).getWorksheet(CONTROL);
  assert(sheet,'Planilha sem a identificação da aplicação.',422);
  const control={};sheet.eachRow(row=>{control[plain(row.getCell(1).value)]=plain(row.getCell(2).value);});
  return control;
}

// Confere tudo e devolve todos os erros de uma vez. `rules` examina as respostas de uma linha.
export async function readAnswers(buffer,{columns,rows,control,rules}) {
  const workbook=await open(buffer),sheet=workbook.getWorksheet(MAIN),errors=[],found=await readControl(buffer);
  for(const [key,value] of Object.entries(control))assert(found[key]===String(value),`Planilha de outra rodada ou de outro avaliador (${key}).`,422);
  assert(sheet,'Aba de julgamento ausente.',422);
  columns.forEach((column,index)=>{if(plain(sheet.getCell(HEADER_ROW,index+1).value)!==column.header)errors.push(`Coluna ${letter(index+1)}: cabeçalho alterado (esperado "${column.header}").`);});
  assert(errors.length===0,`Planilha recusada.\n${errors.join('\n')}`,422);
  const expected=new Map(rows.map(row=>[row.item,row])),answers=new Map();
  sheet.eachRow((row,number)=>{
    if(number<=HEADER_ROW)return;
    const values=Object.fromEntries(columns.map((column,index)=>[column.key,normalized(plain(row.getCell(index+1).value))]));
    if(Object.values(values).every(value=>value===''))return;
    const at=problem=>{if(errors.length<100)errors.push(`Linha ${number}${values.item ? ` (${values.item})` : ''}: ${problem}`);};
    const original=expected.get(values.item);
    if(!original)return at('item desconhecido');
    if(answers.has(values.item))return at('item repetido');
    for(const column of columns)if(column.kind!=='answer' && values[column.key]!==normalized(original[column.key]))at(`a coluna "${column.header}" foi alterada`);
    const given={};
    for(const column of columns.filter(item=>item.kind==='answer')) {
      given[column.key]=values[column.key]==='' ? null : values[column.key];
      if(column.options && given[column.key]!==null && !column.options.includes(given[column.key]))at(`"${given[column.key]}" não é uma opção de "${column.header}"`);
    }
    for(const problem of rules(given))at(problem);
    answers.set(values.item,given);
  });
  for(const item of expected.keys())if(!answers.has(item))errors.push(`Item ${item}: linha ausente`);
  assert(errors.length===0,`Planilha recusada.\n${errors.join('\n')}`,422);
  return answers;
}
