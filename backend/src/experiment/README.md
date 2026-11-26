# Módulo do experimento

Implementa o protocolo descrito no TCC, sobre os projetos, as versões de código, os
documentos e os artefatos do módulo [research](../research/README.md).

```text
experiment/
  agents/    contratos, instruções, entradas e tarefas
  claude/    invocação isolada do Claude Code
  execution/ executor, pausas e andamento da execução
  http/      rotas Express
  judgement/ planilhas, rodadas, concordância e decisões por maioria
  metrics/   tempo, consumo, matriz e dados das questões de pesquisa
  retrieval/ índices, representações e busca
  inputs/    segmentos e regras: validação, importação e congelamento
```
