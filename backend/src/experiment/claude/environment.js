// Somente o necessário para localizar o executável e o login da assinatura. Chaves de API
// e variáveis da sessão de quem iniciou o processo não são repassadas.
const ALLOWED=Object.freeze(['PATH','PATHEXT','SYSTEMROOT','WINDIR','COMSPEC','HOME','HOMEDRIVE','HOMEPATH',
  'USERPROFILE','APPDATA','LOCALAPPDATA','PROGRAMDATA','PROGRAMFILES','TEMP','TMP','LANG']);

export function claudeEnvironment(source=process.env) {
  const result={};
  for(const [key,value] of Object.entries(source))if(value!==undefined && ALLOWED.includes(key.toUpperCase()))result[key]=value;
  // A versão é fixada durante a coleta.
  result.DISABLE_AUTOUPDATER='1';
  result.CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC='1';
  return result;
}
