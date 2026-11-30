# Banco PostgreSQL

O schema `research` guarda projetos, versões do código e documentos. O schema `experiment` guarda o experimento. As tabelas do fluxo anterior da aplicação (migrações 010 a 028) foram mantidas e não são mais usadas. Execute dentro de `backend`:

```powershell
npm run migrate
```

O runner aplica somente arquivos em `database/migrations`, sob transação e advisory lock. Registra nome, checksum SHA-256 (normalizando CRLF/LF) e data em `research.migrations`. Reexecutar não reaplica migrações, e alterar um arquivo já aplicado provoca erro. Para evoluir um banco existente, acrescente uma migração nova.

API e fila recusam iniciar com migração pendente ou checksum divergente.

## Migrações

| Migração | Conteúdo |
| --- | --- |
| 009 | Fundação, projetos/documentos, etapas, requisitos/casos e revisões |
| 010 | Inspeções técnicas no SHA |
| 011 | Subetapa de automação e scripts versionados |
| 012 | Trabalhos do executor, evidências e resultados individuais |
| 013 | Análises do agente 4 e decisão humana separada |
| 014 | Partes/checkpoints de requisitos e consolidação |
| 015 | Continuação de execuções e origem dos checkpoints reaproveitados |
| 016 | Decisão de edição separada da aprovação, preservando antes/depois |
| 017 | Lotes/checkpoints de casos, códigos dos requisitos, mapeamentos e vínculo às tentativas |
| 018 | Lotes de scripts, cenários-alvo, decisões por cenário e tentativas de geração |
| 019 | Sessões, turnos e chamadas de ferramentas dos agentes; vínculos, contadores e idempotência |
| 020 | Papel A1, sessões por parte de requisitos e unicidade da sessão ativa por unidade de trabalho |
| 021 | Papel A2 textual e sessões por lote de casos, com retomada e orçamento por unidade |
| 022 | Papel A4 com sessões de investigação de evidências por etapa |
| 023 | Mensagens A2 → A1, vínculos/revisões imutáveis e sessões filhas com retomada e orçamento |
| 024 | Planos de execução, vários bundles por análise e tentativas por trabalho; planos legados preservam IDs/evidências |
| 025 | Sessões A3 por fase, propostas imutáveis de plano/diagnóstico e vínculo à autorização |
| 026 | Consulta A3 → A2 sobre script/versão/resultado, com integridade do vínculo e sessão filha A2 |
| 027 | Condição autônoma, autorização inicial, elegibilidade técnica separada da revisão e fundação de eventos/snapshots |
| 028 | Julgamentos humanos posteriores sobre execução ou snapshot, com referência/justificativa e autoria separadas |
| 029 e 030 | Segmentos e regras do experimento, com congelamento |
| 031 | Execuções, sessões, chamadas ao modelo e pausas |
| 032 | Índices e consultas de recuperação |
| 033 | Passos, apontamentos, casos, testes, revisões, execuções, pareceres e devoluções |
| 034 | Consumo de cache por duração |
| 035 | Rodadas de julgamento, itens, julgamentos individuais e decisões dos itens sem maioria. As tabelas de gabarito criadas aqui foram removidas na 040 |
| 036 | Conferência por amostra dos segmentos |
| 037 | Posição de cada execução na fila |
| 038 | Unicidade do número de repetição entre execuções válidas |
| 039 | Execução que refaz outra, invalidada ou cancelada |
| 040 | Remoção das tabelas de gabarito: os especialistas julgam o que os agentes produziram, e a decisão é por maioria |
| 041 | Remoção da versão do sistema: os projetos são avaliados só no commit fixado, sem cópias com defeitos inseridos |
| 042 | Formato das unidades de recuperação, com `package` e imports na unidade de cada classe |

Até a 039, as migrações só acrescentam. A 040 e a 041 removem o gabarito e a versão do sistema, que deixaram de fazer parte do protocolo. Nenhum gabarito chegou a ser registrado em uma execução de avaliação.

Os scripts do fluxo anterior foram removidos do repositório e continuam no histórico do Git. A numeração das migrações foi mantida para preservar os registros e os checksums de bancos já inicializados.

## Artefatos

Documentos e respostas grandes ficam no armazenamento privado de artefatos (`backend/artifacts`). O PostgreSQL guarda as referências e os hashes. Uma cópia só do banco não preserva os PDFs, as extrações, as entradas e as saídas.

## Bancos de teste

Os testes de integração exigem `TEST_DATABASE_URL` com um banco cujo nome comece por `tcc_test_`. O runner de testes nunca deve apontar para o banco da pesquisa. As fixtures ficam nesse banco separado, e os artefatos da suíte são temporários. Para uma execução totalmente vazia, crie outro banco de teste.

Dentro de `backend`, `node scripts/test-agents-local.mjs` roda os testes contra esse banco. A variável pode ficar em `.local/agent-tests.env`, na raiz, que o Git ignora. O script valida o destino, passa a URL ao processo de testes sem exibi-la e não deduz nem cria o destino a partir do banco da pesquisa. Aceita caminhos de testes como argumentos.

Para os testes de navegador, use `node scripts/test-agents-local.mjs --browser` e configure `TEST_BROWSER_DATABASE_URL` com outro banco `tcc_test_*`. O script recusa o mesmo banco para as duas suítes, porque as filas disputariam as mesmas fixtures. `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` seleciona um Chromium já instalado.
