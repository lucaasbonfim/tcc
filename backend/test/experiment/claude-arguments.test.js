import test from 'node:test';
import assert from 'node:assert/strict';
import {buildArguments,CLAUDE_MODEL} from '../../src/experiment/claude/arguments.js';
import {claudeEnvironment} from '../../src/experiment/claude/environment.js';

const base={schema:{type:'object',properties:{},required:[]},systemPromptFile:'/tmp/instrucoes.txt',effort:'medium',maxTurns:20,
  sessionId:'3f2b8c1e-6f2a-4c0d-9a53-0d5f2f1b7a10'};
const valueOf=(args,flag)=>args[args.indexOf(flag)+1];

test('chamada nova fixa modelo, isolamento e identificador da sessão',()=>{
  const args=buildArguments(base);
  for(const flag of ['-p','--restricted','--safe-mode','--strict-mcp-config','--disable-slash-commands'])assert.ok(args.includes(flag),flag);
  assert.equal(valueOf(args,'--model'),CLAUDE_MODEL);
  assert.equal(valueOf(args,'--tools'),'Read');
  assert.equal(valueOf(args,'--session-id'),base.sessionId);
  assert.deepEqual(JSON.parse(valueOf(args,'--json-schema')),base.schema);
  assert.ok(!args.includes('--resume') && !args.includes('--fallback-model') && !args.includes('--bare'));
});

test('retomada usa a sessão existente',()=>{
  const args=buildArguments({...base,resume:true});
  assert.equal(valueOf(args,'--resume'),base.sessionId);assert.ok(!args.includes('--session-id'));
});

test('recusa ferramentas que executam comandos e parâmetros inválidos',()=>{
  assert.throws(()=>buildArguments({...base,tools:['Read','Bash']}),/leitura/);
  assert.throws(()=>buildArguments({...base,effort:'ultra'}),/esforço/);
  assert.throws(()=>buildArguments({...base,maxTurns:0}),/turnos/);
  assert.throws(()=>buildArguments({...base,sessionId:'x'}),/Identificador/);
  assert.throws(()=>buildArguments({...base,schema:null}),/Esquema/);
});

test('ambiente não repassa chaves de API nem a sessão de origem',()=>{
  const env=claudeEnvironment({Path:'C:/bin',USERPROFILE:'C:/Users/x',ANTHROPIC_API_KEY:'segredo',ANTHROPIC_BASE_URL:'x',CLAUDECODE:'1',CLAUDE_CODE_SESSION_ID:'y',DB_PASSWORD:'z',GEMINI_API_KEY:'k'});
  assert.deepEqual(Object.keys(env).sort(),['CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC','CLAUDE_CODE_FILE_READ_MAX_OUTPUT_TOKENS','CLAUDE_CODE_MAX_OUTPUT_TOKENS','DISABLE_AUTOUPDATER',
    'MAX_STRUCTURED_OUTPUT_RETRIES','Path','USERPROFILE']);
  assert.equal(env.MAX_STRUCTURED_OUTPUT_RETRIES,'3');assert.equal(claudeEnvironment({},0).MAX_STRUCTURED_OUTPUT_RETRIES,'1');
});
