import {test,expect} from '@playwright/test';
import {createRequire} from 'node:module';
import {readFile} from 'node:fs/promises';
import {createExecutions,draftProject} from './experiment-fixture.js';

const ExcelJS=createRequire(new URL('../../backend/package.json',import.meta.url))('exceljs');
const XLSX='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
async function downloaded(page,name) {
  const waiting=page.waitForEvent('download');await page.getByRole('button',{name,exact:true}).first().click();
  return readFile(await (await waiting).path());
}
// Responde a planilha por cabeçalho, como o avaliador faria no Excel.
async function answered(buffer,decide) {
  const workbook=new ExcelJS.Workbook();await workbook.xlsx.load(buffer);
  const sheet=workbook.getWorksheet('Julgamento'),headers=sheet.getRow(5).values;let index=0;
  sheet.eachRow((row,number)=>{if(number>5)for(const [header,value] of Object.entries(decide(index++)))row.getCell(headers.indexOf(header)).value=value;});
  return {name:'respondida.xlsx',mimeType:XLSX,buffer:Buffer.from(await workbook.xlsx.writeBuffer())};
}

test('conferência, gabarito fechado, julgamento às cegas e decisão das discordâncias',async({page},testInfo)=>{
  test.setTimeout(120000);
  const errors=[];page.on('pageerror',error=>errors.push(error.message));
  const project=await draftProject(page,'Avaliação E2E');
  await page.getByLabel('Tamanho da amostra (de 1)').fill('1');
  await page.getByRole('button',{name:'Sortear amostra'}).click();
  await page.getByRole('button',{name:'Congelar versão 1'}).click();
  await expect(page.getByRole('alert')).toContainText('ainda não foi importada');
  const check=await downloaded(page,'Baixar planilha de conferência'),yes={'Texto fiel ao documento?':'Sim','Limites corretos?':'Sim','Identificador, tipo e páginas corretos?':'Sim'};
  await page.getByLabel('Planilha de conferência respondida').setInputFiles(await answered(check,()=>yes));
  await page.getByRole('button',{name:'Importar conferência'}).click();
  await expect(page.getByText(/Conferência aprovada/)).toBeVisible();
  await page.getByRole('button',{name:'Congelar versão 1'}).click();
  await expect(page.getByText(/Hash do conteúdo/)).toBeVisible();

  await page.goto(project);await page.getByRole('link',{name:'Avaliação humana'}).click();
  const reference=await answered(await downloaded(page,'Baixar modelo'),index=>index===0 ? {'Usar esta linha?':'Sim','Tipo de problema':'omissao','Segmentos':'PROJ-S001','Trechos':'t','Justificativa':'j'} : {});
  await page.getByLabel('Planilha final: Problemas nos requisitos (QP1)').setInputFiles(reference);
  await page.getByRole('button',{name:'Fechar gabarito'}).first().click();
  await expect(page.getByText('Será importado depois de encerradas todas as execuções.')).toBeVisible();
  await expect(page.getByText('Disponível depois da primeira execução concluída.')).toBeVisible();

  await createExecutions(page,project);
  await page.goto(`${project}/judgement`);
  await expect(page.getByText('este gabarito não pode mais ser fechado')).toBeVisible();
  await page.getByLabel('A mesma planilha que foi fechada: Problemas nos requisitos (QP1)').setInputFiles(reference);
  await page.getByRole('button',{name:'Importar gabarito'}).click();
  await expect(page.getByText('1 itens importados')).toBeVisible();

  await page.getByLabel('O que será julgado').selectOption('findings');
  await page.getByLabel('Nome da rodada').fill('Apontamentos');
  await page.getByRole('button',{name:'Criar rodada'}).click();
  await expect(page.getByRole('heading',{name:'Avaliador A1'})).toBeVisible();
  const correct={'Julgamento':'Correto','Item do gabarito':'P01'},wrong={'Julgamento':'Incorreto','Justificativa':'Não procede.'};
  await page.getByLabel('Planilha respondida por A1').setInputFiles(await answered(await downloaded(page,'Baixar planilha de A1'),()=>({'Julgamento':'Incorreto'})));
  await page.getByRole('button',{name:'Importar respostas de A1'}).click();
  await expect(page.getByRole('alert')).toContainText('falta a justificativa');
  for(const [judge,decide] of [['A1',()=>correct],['A2',index=>index===0 ? correct : wrong]]) {
    await page.getByLabel(`Planilha respondida por ${judge}`).setInputFiles(await answered(await downloaded(page,`Baixar planilha de ${judge}`),decide));
    await page.getByRole('button',{name:`Importar respostas de ${judge}`}).click();
    await expect(page.getByLabel(`Planilha respondida por ${judge}`)).toHaveCount(0);
  }
  await expect(page.getByRole('row',{name:/Julgamento 2 1 0 50,0%/})).toBeVisible();
  await expect(page.getByText('Faltam 1 decisões para encerrar a rodada.')).toBeVisible();
  await page.screenshot({path:testInfo.outputPath('julgamento.png'),fullPage:true});
  await page.getByLabel('Julgamento (decisão)').selectOption('Correto');
  await page.getByLabel('Item do gabarito (decisão)').selectOption('P01');
  await page.getByLabel('Justificativa da decisão').fill('Decidido em conjunto.');
  await page.getByRole('button',{name:'Registrar decisão de I002'}).click();
  const results=(await downloaded(page,'Exportar resultado')).toString('utf8');
  expect(results).toContain('consolidada');expect(results).toContain('multi_agent');
  await expect(page.getByRole('alert')).toHaveCount(0);
  expect(errors).toEqual([]);
});
