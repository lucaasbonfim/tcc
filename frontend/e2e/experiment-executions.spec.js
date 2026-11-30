import {test,expect} from '@playwright/test';
import {createExecutions,frozenProject} from './experiment-fixture.js';

test('pesquisador configura as duas configurações, acompanha a fila e exporta as tabelas',async({page},testInfo)=>{
  const errors=[];page.on('pageerror',error=>errors.push(error.message));
  const project=await frozenProject(page,'Execuções E2E');
  await page.goto(project);await page.getByRole('link',{name:'Execuções',exact:true}).click();
  await expect(page.getByText(/[Gg]abarito/)).toHaveCount(0);
  await expect(page.getByText('Disponível depois da primeira execução concluída.')).toBeVisible();
  await createExecutions(page,project);
  for(const name of ['Centralizada','Multiagente'])await expect(page.getByRole('link',{name})).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await page.screenshot({path:testInfo.outputPath('execucoes.png'),fullPage:true});
  const download=page.waitForEvent('download');
  await page.getByRole('button',{name:'Matriz de rastreabilidade'}).click();
  expect((await download).suggestedFilename()).toBe('matriz.csv');
  const excel=page.waitForEvent('download');
  await page.getByRole('button',{name:'Exportar tudo em Excel'}).click();
  expect((await excel).suggestedFilename()).toBe('tabelas.xlsx');
  expect(errors).toEqual([]);
});
