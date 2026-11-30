# Código compartilhado

Módulos usados pelo backend e pelo executor. Não têm dependências externas nem acessam o banco.

| Arquivo | Conteúdo |
| --- | --- |
| `execution-protocol.js` | Serialização canônica, SHA-256, validação de identificadores e do pacote de arquivos do protocolo `v1` do executor |
| `project-source.js` | Obtenção do código de um projeto no GitHub, exatamente no commit pedido, sem executar nada dele. Localiza o projeto Maven na raiz ou em uma única pasta de primeiro nível |
| `execution-fixture.js` | Dados sintéticos para os testes. Nunca representam a execução de um repositório real |
