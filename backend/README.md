# Backend

Express e PostgreSQL (pgvector), com autenticação administrativa. Instalação e variáveis: [README principal](../README.md).

```powershell
npm ci
npm run migrate
npm start
# Outro terminal: fila do experimento
npm run worker
```

A API e a fila compartilham o banco e o diretório de artefatos, e recusam iniciar com migração pendente. `npm run dev:local`, na raiz, inicia tudo.

## API

Prefixo `/api`. Respostas em `{data: ...}`; erros em `{error: ...}`. A sessão usa o cookie HTTP-only `tcc_session`. Fora de `/health` e do login, as rotas exigem a sessão do pesquisador e a origem configurada.

| Método | Caminho | Uso |
| --- | --- | --- |
| GET | `/health` | Disponibilidade |
| POST, GET, POST | `/auth/admin/login`, `/auth/me`, `/auth/logout` | Sessão |
| GET/POST | `/research/projects` | Listar e cadastrar |
| GET/PUT | `/research/projects/:projectId` | Consultar e editar (resolve nova versão do código) |
| POST | `/research/projects/:projectId/documents` | Enviar PDF, TXT ou MD |
| GET | `/research/projects/:projectId/documents/:documentId[/download]` | Extração por página e original |

As rotas abaixo ficam sob `/experiment/projects/:projectId`. Arquivos JSON e planilhas seguem como `application/octet-stream`.

| Método | Caminho | Uso |
| --- | --- | --- |
| POST | `/documents/:documentId/segment-sets` | Importar segmentos |
| GET | `/segment-sets[/:setId]` | Consultar versões |
| PUT | `/segment-sets/:setId/rules` | Importar regras |
| POST | `/segment-sets/:setId/segments/:internalId/confirmation` | Confirmar texto literal |
| GET/POST | `/segment-sets/:setId/check` | Consultar e sortear a amostra de conferência |
| GET, POST | `/segment-sets/:setId/check/workbook.xlsx`, `/check/answers` | Planilha e respostas da conferência |
| POST | `/segment-sets/:setId/freeze` | Congelar |
| GET/POST | `/executions` | Listar e criar repetições |
| GET | `/executions/:executionId[/export.json]` | Registros completos |
| POST | `/executions/:executionId/cancel`, `/retry` | Cancelar e retomar do último passo |
| GET | `/tables/:table.csv` | Tabelas das questões de pesquisa |
| GET | `/references` | Situação dos gabaritos |
| GET | `/references/:kind/segment-sets/:setId/template.xlsx` | Modelo do gabarito |
| POST | `/references/:kind/segment-sets/:setId/commitment`, `/content` | Fechar por hash e importar |
| GET/POST | `/judgement-rounds` | Listar e criar rodadas |
| GET | `/judgement-rounds/:roundId` | Situação e concordância |
| GET, POST | `/judgement-rounds/:roundId/judges/:judge/workbook.xlsx`, `/answers` | Planilha às cegas e respostas |
| GET | `/judgement-rounds/:roundId/discussion` | Itens a discutir |
| PUT | `/judgement-rounds/:roundId/items/:code/decision` | Decisão consolidada |
| GET | `/judgement-rounds/:roundId/results.csv` | Resultado com a origem, depois da rodada encerrada |
