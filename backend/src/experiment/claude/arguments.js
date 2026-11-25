import {assert,uuid} from '../../research/shared/errors.js';

export const CLAUDE_MODEL='claude-sonnet-5-5';
export const EFFORT_LEVELS=Object.freeze(['low','medium','high','xhigh','max']);

// O isolamento vem de três opções: --restricted ignora configurações pessoais e limita
// a leitura ao diretório de trabalho, --safe-mode desliga CLAUDE.md, skills e plugins
// do usuário, e --strict-mcp-config impede servidores MCP.
const ISOLATION=Object.freeze(['--restricted','--safe-mode','--strict-mcp-config','--disable-slash-commands']);

export function buildArguments({schema,systemPromptFile,effort,maxTurns,sessionId,resume=false,tools=['Read']}) {
  assert(schema?.type==='object','Esquema JSON da saída obrigatório.',422);
  assert(typeof systemPromptFile==='string' && systemPromptFile.length>0,'Arquivo de instruções obrigatório.',422);
  assert(EFFORT_LEVELS.includes(effort),'Nível de esforço inválido.',422);
  assert(Number.isInteger(maxTurns) && maxTurns>0 && maxTurns<=200,'Limite de turnos inválido.',422);
  assert(Array.isArray(tools) && tools.every(tool=>tool==='Read'),'Somente a ferramenta de leitura é permitida.',422);
  uuid(sessionId);
  return ['-p',...ISOLATION,
    '--model',CLAUDE_MODEL,'--effort',effort,
    '--tools',tools.join(','),
    '--system-prompt-file',systemPromptFile,
    '--json-schema',JSON.stringify(schema),
    '--output-format','stream-json','--verbose',
    '--max-turns',String(maxTurns),
    ...(resume ? ['--resume',sessionId] : ['--session-id',sessionId])];
}
