import {test,expect} from '@playwright/test';
import {createHash} from 'node:crypto';

const text='[RF001] Registrar usuários.\nO sistema deve permitir que o administrador registre usuários.\nA senha deve ter ao menos oito caracteres para ser aceita.';
const json=(name,value)=>({name,mimeType:'application/json',buffer:Buffer.from(JSON.stringify(value))});
const segment=(number,texto_literal)=>({id_interno:`PROJ-S00${number}`,id_original:'RF001',tipo:'Requisito funcional',paginas:[1],texto_literal,transcricao_de_imagem:false});

test('pesquisador importa segmentos e regras, confirma o texto e congela o conjunto',async({page},testInfo)=>{
  const errors=[];page.on('pageerror',error=>errors.push(error.message));
  await page.goto('/');
  await page.getByLabel('E-mail',{exact:true}).fill('researcher@example.test');
  await page.getByLabel('Senha',{exact:true}).fill('E2E-Research-Only');
  await page.getByRole('button',{name:'Entrar',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Início'})).toBeVisible();
  await page.getByRole('navigation',{name:'Navegação principal'}).getByRole('link',{name:'Projetos',exact:true}).click();
  await page.getByRole('link',{name:'+ Cadastrar projeto',exact:true}).click();
  await page.getByLabel('Nome do projeto',{exact:true}).fill(`Entradas E2E ${Date.now()}`);
  await page.getByLabel('Repositório público do GitHub').fill('https://github.com/example/repo');
  await page.getByRole('button',{name:'Salvar projeto'}).click();
  await page.getByLabel('Selecionar documento').setInputFiles({name:'requisitos.txt',mimeType:'text/plain',buffer:Buffer.from(text)});
  await page.getByRole('button',{name:'Adicionar documento',exact:true}).click();
  await expect(page.getByText('requisitos.txt · v1 · 1 páginas')).toBeVisible();

  await page.getByRole('link',{name:'Segmentos e regras'}).click();
  await page.getByLabel('Documento de origem').selectOption({index:1});
  const sha256=createHash('sha256').update(text).digest('hex');
  await expect(page.getByText(sha256)).toBeVisible();
  const file=(segmentos,documento_sha256=sha256)=>json('segmentos.json',{versao_formato:'1',documento_sha256,segmentos});
  await page.getByLabel('Arquivo de segmentos (JSON)').setInputFiles(file([segment(1,'x')],'f'.repeat(64)));
  await page.getByRole('button',{name:'Importar como nova versão'}).click();
  await expect(page.getByRole('alert')).toContainText('não corresponde ao documento selecionado');

  await page.getByLabel('Arquivo de segmentos (JSON)').setInputFiles(file([segment(1,'O sistema deve permitir que o administrador registre usuários.'),segment(2,'Texto que não está no documento.')]));
  await page.getByRole('button',{name:'Importar como nova versão'}).click();
  await expect(page.getByRole('heading',{name:'Versão 1',exact:true})).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(page.getByText('Identificador original repetido: RF001 (PROJ-S001, PROJ-S002)')).toBeVisible();
  await expect(page.getByText(/fora dos segmentos \(2 linhas\)/)).toBeVisible();
  const freeze=page.getByRole('button',{name:'Congelar versão 1'});
  await expect(freeze).toBeDisabled();
  await page.getByLabel('Por que este texto é literal?').fill('Conferido no documento original.');
  await page.getByRole('button',{name:'Confirmar texto de PROJ-S002'}).click();
  await expect(page.getByText('Justificativa: Conferido no documento original.')).toBeAttached();
  await expect(freeze).toBeDisabled();

  const rules={versao_formato:'1',regras:[{id_regra:'PROJ-R01',enunciado:'Somente o administrador registra usuários.',segmentos:['PROJ-S001']}]};
  await page.getByLabel('Arquivo de regras (JSON)').setInputFiles(json('regras.json',rules));
  await page.getByRole('button',{name:'Importar regras'}).click();
  await expect(page.getByRole('cell',{name:'PROJ-R01'})).toBeVisible();
  await page.screenshot({path:testInfo.outputPath('rascunho.png'),fullPage:true});
  await freeze.click();
  await expect(page.getByText(/Hash do conteúdo/)).toBeVisible();
  await expect(page.getByRole('cell',{name:'Congelado'})).toBeVisible();
  await expect(page.getByLabel('Arquivo de regras (JSON)')).toHaveCount(0);
  await page.screenshot({path:testInfo.outputPath('congelado.png'),fullPage:true});
  expect(errors).toEqual([]);
});
