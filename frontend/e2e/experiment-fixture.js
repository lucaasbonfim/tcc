import {expect} from '@playwright/test';
import {createHash} from 'node:crypto';

export const json=(name,value)=>({name,mimeType:'application/json',buffer:Buffer.from(JSON.stringify(value))});
export const text='[RF001] Registrar usuários.\nO sistema deve permitir que o administrador registre usuários.';

// Entra, cadastra um projeto com documento e importa um segmento e uma regra. Devolve o endereço do projeto.
export async function draftProject(page,name) {
  await page.goto('/');
  await page.getByLabel('E-mail',{exact:true}).fill('researcher@example.test');
  await page.getByLabel('Senha',{exact:true}).fill('E2E-Research-Only');
  await page.getByRole('button',{name:'Entrar',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Início'})).toBeVisible();
  await page.getByRole('navigation',{name:'Navegação principal'}).getByRole('link',{name:'Projetos',exact:true}).click();
  await page.getByRole('link',{name:'+ Cadastrar projeto',exact:true}).click();
  await page.getByLabel('Nome do projeto',{exact:true}).fill(`${name} ${Date.now()}`);
  await page.getByLabel('Repositório público do GitHub').fill('https://github.com/example/repo');
  await page.getByRole('button',{name:'Salvar projeto'}).click();
  await page.getByLabel('Selecionar documento').setInputFiles({name:'requisitos.txt',mimeType:'text/plain',buffer:Buffer.from(text)});
  await page.getByRole('button',{name:'Adicionar documento',exact:true}).click();
  await expect(page.getByText('requisitos.txt · v1 · 1 páginas')).toBeVisible();
  const projectUrl=page.url();
  await page.getByRole('link',{name:'Segmentos e regras'}).click();
  await page.getByLabel('Documento de origem').selectOption({index:1});
  await page.getByLabel('Arquivo de segmentos (JSON)').setInputFiles(json('segmentos.json',{versao_formato:'1',documento_sha256:createHash('sha256').update(text).digest('hex'),
    segmentos:[{id_interno:'PROJ-S001',id_original:'RF001',tipo:'Requisito funcional',paginas:[1],texto_literal:'O sistema deve permitir que o administrador registre usuários.',transcricao_de_imagem:false}]}));
  await page.getByRole('button',{name:'Importar como nova versão'}).click();
  await page.getByLabel('Arquivo de regras (JSON)').setInputFiles(json('regras.json',{versao_formato:'1',regras:[{id_regra:'PROJ-R01',enunciado:'Somente o administrador registra usuários.',segmentos:['PROJ-S001']}]}));
  await page.getByRole('button',{name:'Importar regras'}).click();
  await expect(page.getByRole('cell',{name:'PROJ-R01'})).toBeVisible();
  return projectUrl;
}
export async function frozenProject(page,name) {
  const projectUrl=await draftProject(page,name);
  await page.getByRole('button',{name:'Congelar versão 1'}).click();
  await expect(page.getByText(/Hash do conteúdo/)).toBeVisible();
  return projectUrl;
}
export async function createExecutions(page,projectUrl,{repetitions='1'}={}) {
  await page.goto(`${projectUrl}/executions`);
  await page.getByLabel('Conjunto de segmentos').selectOption({index:1});
  await page.getByLabel('Versão do código').selectOption({index:1});
  await page.getByLabel('Versão do sistema').selectOption('original');
  await page.getByLabel('Nível de esforço').selectOption('medium');
  for(const [label,value] of [['Repetições',repetitions],['Rodadas de revisão','2'],['Ciclos de correção','2'],['Segmentos recuperados','3'],['Unidades de código recuperadas','3']])await page.getByLabel(label).fill(value);
  await page.getByRole('button',{name:'Criar execuções'}).click();
  await expect(page.getByRole('row',{name:/Concluída/})).toHaveCount(2*Number(repetitions),{timeout:40000});
}
