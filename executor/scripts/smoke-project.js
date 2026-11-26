// Verificação técnica do executor por projeto, com um projeto Spring sintético (Lombok e Mockito).
import {mkdir,mkdtemp,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {sha256} from '../../shared/execution-protocol.js';
import {docker} from '../src/docker.js';
import {buildProjectImage} from '../src/project-image.js';
import {executeProjectTest} from '../src/project-execution.js';

const pom=`<project xmlns="http://maven.apache.org/POM/4.0.0"><modelVersion>4.0.0</modelVersion>
<parent><groupId>org.springframework.boot</groupId><artifactId>spring-boot-starter-parent</artifactId><version>3.2.5</version></parent>
<groupId>smoke</groupId><artifactId>smoke</artifactId><version>1</version>
<dependencies><dependency><groupId>org.springframework.boot</groupId><artifactId>spring-boot-starter-data-jpa</artifactId></dependency>
<dependency><groupId>org.projectlombok</groupId><artifactId>lombok</artifactId><optional>true</optional></dependency></dependencies></project>`;
const sources={
  'Aluno.java':'package smoke; @lombok.Getter @lombok.AllArgsConstructor public class Aluno { private Long id; private int faltas; }',
  'AlunoRepository.java':'package smoke; public interface AlunoRepository extends org.springframework.data.jpa.repository.JpaRepository<Aluno,Long> {}',
  'AlunoService.java':`package smoke; @org.springframework.stereotype.Service @lombok.RequiredArgsConstructor public class AlunoService {
    private final AlunoRepository repository;
    public boolean reprovado(Long id) { return repository.findById(id).orElseThrow(() -> new IllegalArgumentException("inexistente")).getFaltas() > 10; } }`,
};
const imports=`package smoke; import org.junit.jupiter.api.*; import org.mockito.*; import java.util.Optional;
import static org.junit.jupiter.api.Assertions.*; import static org.mockito.Mockito.*;`;
const body=content=>`${imports}\nclass RegraTest { AlunoRepository repository=mock(AlunoRepository.class); AlunoService service=new AlunoService(repository); @Test void regra() throws Exception { ${content} } }`;
const given='when(repository.findById(1L)).thenReturn(Optional.of(new Aluno(1L,11)));';
const scenarios=[
  ['aprovado com Mockito e Lombok',body(`${given} assertTrue(service.reprovado(1L));`),result=>result.status==='executed' && result.tests[0].status==='passed'],
  ['falha de verificação',body(`${given} assertFalse(service.reprovado(1L));`),result=>result.status==='executed' && result.tests[0].status==='failed'],
  ['classe concreta simulada',body('Aluno aluno=mock(Aluno.class); when(aluno.getFaltas()).thenReturn(3); when(repository.findById(2L)).thenReturn(Optional.of(aluno)); assertFalse(service.reprovado(2L));'),result=>result.tests[0]?.status==='passed'],
  ['erro de preparação',body('String texto=null; texto.length();'),result=>result.tests[0]?.status==='test_error'],
  ['erro de compilação',body('int x="a";'),result=>result.status==='compilation_error'],
  ['sem testes',`${imports}\nclass RegraTest {}`,result=>result.status==='no_tests'],
  ['sem acesso à rede',body('assertThrows(java.io.IOException.class,()->new java.net.Socket("1.1.1.1",80));'),result=>result.tests[0]?.status==='passed'],
  ['sem escrita fora das áreas temporárias',body('assertThrows(java.io.IOException.class,()->java.nio.file.Files.writeString(java.nio.file.Path.of("/opt/project/x"),"x"));'),result=>result.tests[0]?.status==='passed'],
  ['laço infinito interrompido',body('while(true){}'),result=>result.status==='timeout',{timeout_ms:12000}],
  ['memória limitada',body('var lista=new java.util.ArrayList<byte[]>(); while(true) lista.add(new byte[1048576]);'),result=>result.tests[0]?.status==='test_error' || result.status==='resource_limit'],
  ['registro longo preservado',body('for(int i=0;i<6000;i++) System.out.println("linha "+i+" "+"x".repeat(40));'),result=>result.status==='executed' && result.stdout.includes('linha 5999')],
  ['saída acima do limite do contêiner',body('for(int i=0;i<60000;i++) System.out.println("linha "+i+" "+"x".repeat(40));'),result=>result.status==='resource_limit'],
];

const source=await mkdtemp(join(tmpdir(),'tcc-smoke-project-'));
let failed=0;
try {
  await mkdir(join(source,'src/main/java/smoke'),{recursive:true});await writeFile(join(source,'pom.xml'),pom);
  for(const [name,content] of Object.entries(sources))await writeFile(join(source,'src/main/java/smoke',name),content);
  const base=await docker(['image','inspect','tcc-executor-java:local-dev','--format','{{.Id}}']);
  if(base.code!==0)throw new Error('Imagem Java do executor ausente. Execute npm run executor:setup.');
  const image=await buildProjectImage({source,commitSha:'0'.repeat(40),baseImage:base.stdout.trim()});
  console.log(`imagem ${image.tag} com ${image.dependencies.length} dependências`);
  for(const [name,code,accept,limits] of scenarios) {
    const result=await executeProjectTest({protocol_version:2,job_id:randomUUID(),image_id:image.image_id,limits,test:{class_name:'smoke.RegraTest',code,sha256:sha256(code)}});
    const passed=accept(result);if(!passed)failed++;
    console.log(`${passed ? 'ok   ' : 'FALHA'} ${name}: ${result.status}, ${result.duration_ms} ms, pico ${Math.round((result.resources?.memory_peak_bytes ?? 0)/1048576)} MiB`);
    if(!passed)console.log(JSON.stringify(result).slice(0,3000));
  }
}finally{await rm(source,{recursive:true,force:true});}
process.exitCode=failed ? 1 : 0;
