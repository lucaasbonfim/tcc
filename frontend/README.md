# Interface

React, Vite e React Router. Configure `VITE_API_URL=http://localhost:3000/api` em `.env`.

```powershell
npm ci
npm run dev
npm run lint
npm run build
```

Telas, em `/admin/projects/:id`: documento e versões do código, `inputs` (segmentos, regras e conferência), `executions` (configuração, fila e tabelas), `executions/:id` (artefatos, versões, tempo e consumo) e `judgement` (julgamento por planilhas, com decisão por maioria).

## Testes no navegador

```powershell
npx playwright install chromium
$env:TEST_DATABASE_URL='postgresql://usuario:senha@localhost:5432/tcc_test_browser'
npm run test:e2e
```

A suíte inicia servidores próprios nas portas 5178 e 3101, com banco real e agentes, embeddings, GitHub e executor simulados. Não usa cota do modelo. O banco precisa ter pgvector e nome iniciado por `tcc_test_`.
