# Módulo do experimento

Implementa o protocolo descrito no TCC, ao lado do módulo `research`. Reaproveita
projetos, versões de código, documentos e artefatos, e não altera o fluxo antigo.

```text
experiment/
  agents/    contratos, instruções, entradas e tarefas
  claude/    invocação isolada do Claude Code
  execution/ executor, pausas e andamento da execução
  http/      rotas Express
  metrics/   tempo, consumo, matriz e dados das questões de pesquisa
  retrieval/ índices, representações e busca
  inputs/    segmentos e regras: validação, importação e congelamento
```
