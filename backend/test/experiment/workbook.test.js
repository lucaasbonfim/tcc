import test from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import {buildWorkbook,readAnswers,readControl} from '../../src/experiment/judgement/workbook.js';

const columns=[{key:'item',header:'Item',kind:'info'},{key:'texto',header:'Texto',kind:'info'},{key:'julgamento',header:'Julgamento',kind:'answer',options:['Correto','Incorreto','Não sei julgar'],missing:'AND({item}<>"",{julgamento}="")'},
  {key:'justificativa',header:'Justificativa',kind:'answer',missing:'AND({julgamento}="Incorreto",{justificativa}="")'}];
const rows=[{item:'I001',texto:'=SOMA(A1)\r\nlinha 2'},{item:'I002',texto:'Outro'}],control={rodada:'r1',avaliador:'A1'};
const spec={title:'Julgamento',instructions:'Escolha.',columns,rows,control,reference:{name:'Gabarito',header:['Código','Descrição'],rows:[['P01','Problema']]}};
const rules=answers=>[...(answers.julgamento===null ? ['falta o julgamento'] : []),...(answers.julgamento==='Incorreto' && !answers.justificativa ? ['falta a justificativa'] : [])];
const edit=async(change,buffer)=>{const workbook=new ExcelJS.Workbook();await workbook.xlsx.load(buffer ?? await buildWorkbook(spec));await change(workbook.getWorksheet('Julgamento'),workbook);return Buffer.from(await workbook.xlsx.writeBuffer());};
const read=buffer=>readAnswers(buffer,{columns,rows,control,rules});
const fill=async sheet=>{sheet.getCell('C6').value='Correto';sheet.getCell('C7').value='Incorreto';sheet.getCell('D7').value='Não consta no segmento.';};
const refused=async(buffer,pattern)=>assert.rejects(read(buffer),error=>error.statusCode===422 && pattern.test(error.message));

test('planilha tem lista fechada, células travadas, destaque do que falta e contador',async()=>{
  await edit((sheet,workbook)=>{
    assert.deepEqual(sheet.getCell('C6').dataValidation.type,'list');assert.equal(sheet.getCell('C6').dataValidation.errorStyle,'stop');
    assert.equal(sheet.getCell('C6').protection.locked,false);assert.notEqual(sheet.getCell('B6').protection?.locked,false);assert.ok(sheet.sheetProtection?.sheet);
    assert.equal(sheet.conditionalFormattings.length,2);assert.match(sheet.getCell('A3').formula ?? sheet.getCell('A3').value.formula,/COUNTA\(C6:C7\)/);
    assert.equal(workbook.getWorksheet('Listas').state,'veryHidden');assert.equal(workbook.getWorksheet('Gabarito').getCell('A2').value,'P01');
    assert.equal(sheet.getCell('B6').type,ExcelJS.ValueType.String);
  });
});

test('respostas preenchidas são lidas',async()=>{
  const answers=await read(await edit(fill));
  assert.deepEqual([...answers],[['I001',{julgamento:'Correto',justificativa:null}],['I002',{julgamento:'Incorreto',justificativa:'Não consta no segmento.'}]]);
  assert.equal((await readControl(await buildWorkbook(spec))).avaliador,'A1');
});

test('ordem das linhas pode mudar, e texto formatado é aceito',async()=>{
  const answers=await read(await edit(sheet=>{
    const first=sheet.getRow(6).values,second=sheet.getRow(7).values;sheet.getRow(6).values=second;sheet.getRow(7).values=first;
    sheet.getCell('C6').value={richText:[{text:'Corr'},{text:'eto'}]};sheet.getCell('C7').value='Não sei julgar';
  }));
  assert.equal(answers.get('I002').julgamento,'Correto');assert.equal(answers.get('I001').julgamento,'Não sei julgar');
});

test('recusa valor colado fora da lista, resposta faltando e justificativa ausente, indicando a linha',async()=>{
  await refused(await edit(async sheet=>{await fill(sheet);sheet.getCell('C6').value='correto';}),/Linha 6 \(I001\): "correto" não é uma opção/);
  await refused(await edit(async sheet=>{await fill(sheet);sheet.getCell('C6').value=null;}),/Linha 6 \(I001\): falta o julgamento/);
  await refused(await edit(async sheet=>{await fill(sheet);sheet.getCell('D7').value=null;}),/Linha 7 \(I002\): falta a justificativa/);
});

test('recusa conteúdo alterado, linha removida ou repetida e cabeçalho trocado',async()=>{
  await refused(await edit(async sheet=>{await fill(sheet);sheet.getCell('B7').value='Alterado';}),/"Texto" foi alterada/);
  await refused(await edit(async sheet=>{await fill(sheet);sheet.getRow(7).values=[];}),/Item I002: linha ausente/);
  await refused(await edit(async sheet=>{await fill(sheet);sheet.getRow(8).values=sheet.getRow(7).values;}),/repetido/);
  await refused(await edit(async sheet=>{await fill(sheet);sheet.getCell('C5').value='Nota';}),/cabeçalho alterado/);
});

test('recusa planilha de outro avaliador, de outra origem ou arquivo qualquer',async()=>{
  await refused(await edit(fill,await buildWorkbook({...spec,control:{...control,avaliador:'A2'}})),/outro avaliador/);
  const other=new ExcelJS.Workbook();other.addWorksheet('x');
  await refused(Buffer.from(await other.xlsx.writeBuffer()),/sem a identificação/);
  await refused(Buffer.from('texto'),/não é uma planilha/);await refused(Buffer.from('PKxxxx'),/não pôde ser lida/);
});
