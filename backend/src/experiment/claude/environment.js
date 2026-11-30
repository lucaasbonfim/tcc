// Somente o necessário para localizar o executável e o login da assinatura. Chaves de API
// e variáveis da sessão de quem iniciou o processo não são repassadas.
const ALLOWED=Object.freeze(['PATH','PATHEXT','SYSTEMROOT','WINDIR','COMSPEC','HOME','HOMEDRIVE','HOMEPATH',
  'USERPROFILE','APPDATA','LOCALAPPDATA','PROGRAMDATA','PROGRAMFILES','TEMP','TMP','LANG']);

export const MAX_FORMAT_CORRECTIONS=2;
// Permite ler o documento inteiro numa única leitura, sem truncar a entrada.
const READ_TOKENS=100000;
// A elaboração dos casos devolve todas as regras do projeto em uma resposta. O Claude Code reduz o valor
// ao teto do modelo quando este for menor, e a resposta que passa do limite é encerrada com erro.
const OUTPUT_TOKENS=64000;

export function claudeEnvironment(source=process.env,formatCorrections=MAX_FORMAT_CORRECTIONS) {
  const result={};
  for(const [key,value] of Object.entries(source))if(value!==undefined && ALLOWED.includes(key.toUpperCase()))result[key]=value;
  // A versão é fixada durante a coleta.
  result.DISABLE_AUTOUPDATER='1';
  result.CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC='1';
  // O limite do Claude Code conta tentativas: a primeira resposta mais as correções de formato.
  result.MAX_STRUCTURED_OUTPUT_RETRIES=String(formatCorrections+1);
  result.CLAUDE_CODE_FILE_READ_MAX_OUTPUT_TOKENS=String(READ_TOKENS);
  result.CLAUDE_CODE_MAX_OUTPUT_TOKENS=String(OUTPUT_TOKENS);
  return result;
}
