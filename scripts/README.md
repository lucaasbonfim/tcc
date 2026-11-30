# Scripts

## Ambiente local

Chamados pelos comandos do `package.json` da raiz. A configuração que criam fica em `.local`, que o Git ignora.

| Comando | Script | O que faz |
| --- | --- | --- |
| `npm run dev:local` | `dev-local.mjs` | Inicia os serviços, aplica as migrações e sobe executor, API, fila e interface. Ctrl+C encerra os processos |
| `npm run services:local` | `local-services.mjs` | Cria e inicia os contêineres do PostgreSQL com pgvector (`tcc-experiment-db`, porta 55433) e do Ollama (`tcc-ollama`, modelo de embeddings `bge-m3`), com imagens fixadas por digest |
| `npm run executor:setup` | `local-executor.mjs setup` | Baixa e confere o JUnit, constrói as imagens do executor e grava a política e o token em `.local/executor-dev` |
| `npm run executor:local` | `local-executor.mjs start` | Faz a preparação acima e inicia o executor em `127.0.0.1:8091` |

Os dados do banco ficam no volume Docker `tcc-experiment-db`. Apagar esse volume apaga o experimento.

## Scripts do backend

Ficam em `backend/scripts` e rodam de dentro de `backend`.

| Script | O que faz |
| --- | --- |
| `hash-password.js` | Gera o hash da senha administrativa lida da entrada padrão |
| `smoke-claude.js` | Faz uma chamada real ao Claude Code para conferir a instalação. Consome cota da assinatura |
| `test-agents-local.mjs` | Roda os testes contra um banco `tcc_test_*` ([detalhes](../database/README.md#bancos-de-teste)) |
| `research-backup.mjs` | Copia o banco com `pg_dump` e os artefatos referenciados no schema `research`. Com `--restore-check <pasta>`, restaura a cópia em um contêiner temporário e confere os hashes |

## Verificação técnica de uma versão anterior

`vvv-jdbc-pilot.mjs`, `pilots/VvvUniquenessProbe.java` e `backend/scripts/capture-vvv-schema.mjs` são de uma verificação técnica feita com a versão anterior da aplicação. Não fazem parte do fluxo do experimento.
