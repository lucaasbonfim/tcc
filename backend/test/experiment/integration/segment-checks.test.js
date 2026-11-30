import test from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import {databaseUrl,segmentsFile,withExperiment} from '../../../test-support/experiment-database.js';
import {createSegmentSetService} from '../../../src/experiment/inputs/segment-sets.js';
import {createSegmentCheckService} from '../../../src/experiment/judgement/segment-checks.js';

const options={skip:!databaseUrl};
const texts=['O sistema deve permitir o registro.','Registrar usuários.','[RF001]'];
const ruleFile={versao_formato:'1',regras:[{id_regra:'PROJ-R01',enunciado:'Regra.',segmentos:['PROJ-S001']}]};
const withCheck=action=>withExperiment(async({pool,store,project,document})=>{
  const sets=createSegmentSetService({pool,store}),set=await sets.import(project.id,document.id,segmentsFile(document,texts));
  await sets.importRules(project.id,set.id,ruleFile);
  const service=createSegmentCheckService({pool,store,random:limit=>limit-1});
  const fill=async decide=>{
    const workbook=new ExcelJS.Workbook();await workbook.xlsx.load(await service.workbook(project.id,set.id));
    const sheet=workbook.getWorksheet('Julgamento');
    sheet.eachRow((row,number)=>{if(number>5)decide(row.getCell(1).value).forEach((value,index)=>{row.getCell(6+index).value=value;});});
    return Buffer.from(await workbook.xlsx.writeBuffer());
  };
  return action({pool,sets,set,project,service,fill});
});

test('sorteia a amostra, espera a conferência e só então congela',options,()=>withCheck(async({pool,sets,set,project,service,fill})=>{
  assert.equal(await service.status(project.id,set.id),null);
  await assert.rejects(service.create(project.id,set.id,{sample:9}),/1 a 3/);
  const check=await service.create(project.id,set.id,{sample:2});
  assert.deepEqual([check.segments,check.population,check.answered_at],[['PROJ-S001','PROJ-S002'],3,null]);
  await assert.rejects(service.create(project.id,set.id,{sample:2}),/já foi sorteada/);
  await assert.rejects(sets.freeze(project.id,set.id),/conferência/);
  await assert.rejects(service.importAnswers(project.id,set.id,await fill(()=>['Sim','Não','Sim',null])),/descreva o que está errado/);
  const file=await fill(()=>['Sim','Sim','Sim',null]);
  assert.deepEqual((await service.importAnswers(project.id,set.id,file)).rejected,[]);
  await assert.rejects(service.importAnswers(project.id,set.id,file),/já foi importada/);
  await assert.rejects(pool.query('UPDATE experiment.segment_checks SET answers=NULL,file=NULL,answered_at=NULL'),/preservado/);
  assert.equal((await sets.freeze(project.id,set.id)).status,'frozen');
}));

test('segmento reprovado exige nova versão do conjunto',options,()=>withCheck(async({sets,set,project,service,fill})=>{
  await service.create(project.id,set.id,{sample:3});
  const {rejected}=await service.importAnswers(project.id,set.id,await fill(id=>id==='PROJ-S002' ? ['Não','Sim','Sim','Falta uma frase.'] : ['Sim','Sim','Sim',null]));
  assert.deepEqual(rejected.map(item=>[item.segment,item.observacao]),[['PROJ-S002','Falta uma frase.']]);
  await assert.rejects(sets.freeze(project.id,set.id),/PROJ-S002/);
}));
