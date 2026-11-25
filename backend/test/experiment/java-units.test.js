import test from 'node:test';
import assert from 'node:assert/strict';
import {javaUnits,maskJava} from '../../src/experiment/retrieval/java-units.js';

const padding=`    // ${'x'.repeat(4200)}\n`;
const symbols=units=>units.map(unit=>`${unit.kind}:${unit.symbol}`).sort();

test('classe pequena é uma unidade com o texto original',()=>{
  const body='@Service\npublic class CursoService {\n  int x = 1;\n  void a() { if (x > 0) { x++; } }\n}';
  const units=javaUnits('src/CursoService.java',`package app;\nimport java.util.List;\n\n${body}\n`);
  assert.deepEqual(symbols(units),['class:CursoService']);
  assert.ok(units[0].content.endsWith(body.split('\n').at(-1)) && units[0].content.includes('void a() { if (x > 0) { x++; } }'));
  assert.equal(units[0].key,'src/CursoService.java#CursoService');
});

test('classe grande separa métodos, construtores e tipos internos',()=>{
  const source=`package app;
public class Servico<T> extends Base {
    private final Map<String, List<T>> mapa = new HashMap<>() {{ put("{", null); }};
    private String texto = "não é } chave { nem ) parêntese";
${padding}
    public Servico(Repo repo) { this.repo = repo; }
    /** Calcula. } */
    @Transactional(readOnly = true)
    public int calcular(int a, List<String> b) throws Erro { return b.stream().map(x -> { return x; }).toList().size(); }
    int calcular(int a) { char c = '}'; return a; }
    abstract void semCorpo();
    static { iniciar(); }
    private static class Interna { int y; }
    enum Estado { ATIVO { int v() { return 1; } }, INATIVO; }
}
`;
  const units=javaUnits('S.java',source),unit=name=>units.find(item=>item.symbol===name);
  assert.deepEqual(symbols(units),['class:Servico','class:Servico.Estado','class:Servico.Interna','method:Servico.Servico','method:Servico.calcular','method:Servico.calcular(2)']);
  assert.ok(unit('Servico.calcular').content.startsWith('/** Calcula. } */') && unit('Servico.calcular').content.endsWith('.size(); }'));
  assert.ok(unit('Servico').content.includes('semCorpo') && unit('Servico').content.includes('mapa') && unit('Servico').content.includes('static { iniciar(); }'));
  assert.ok(!unit('Servico').content.includes('calcular('));
  for(const item of units.filter(item=>item.kind==='method'))assert.ok(source.includes(item.content),item.symbol);
});

test('records, interfaces e mais de um tipo por arquivo',()=>{
  assert.deepEqual(symbols(javaUnits('R.java','record Dados(@NotNull Long id, String nome) {}\ninterface Repo extends JpaRepository<A, Long> { A buscar(Long id); }')),['class:Dados','class:Repo']);
});

test('arquivo que não pode ser dividido entra inteiro',()=>{
  const units=javaUnits('pacote/package-info.java','/** Documentação. */\npackage app;');
  assert.deepEqual(symbols(units),['file:package-info.java']);
  assert.deepEqual(symbols(javaUnits('X.java','class X { void a() {')),['file:X.java']);
});

test('máscara preserva posições e quebras de linha',()=>{
  const source='a "x\\"{" /* } \n */ \'{\' """\n{ \\""" }\n""" b';
  const mask=maskJava(source);
  assert.equal(mask.length,source.length);assert.ok(!/[{}"']/.test(mask));assert.equal(mask.split('\n').length,source.split('\n').length);
});
