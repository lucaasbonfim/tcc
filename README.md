# Requisita

Aplicação do TCC **"Análise de Requisitos e Testes de Software com Inteligência Artificial Generativa: Uma Abordagem Multiagente"**. Executa o experimento que compara duas configurações, centralizada e multiagente, na análise de requisitos, na elaboração de casos e testes unitários, na execução isolada e na avaliação dos resultados.

## Partes

| Parte | Função |
| --- | --- |
| [backend](backend/README.md) | API e fila do experimento ([módulo](backend/src/experiment/README.md)) |
| [frontend](frontend/README.md) | Interface do pesquisador |
| [executor](executor/README.md) | Compila e executa cada teste em um contêiner próprio |
| [database](database/README.md) | Migrações |
| shared | Protocolo e obtenção do código usados pelo backend e pelo executor |

## Rodar localmente

Requisitos: Node.js 20.19+, Docker Desktop com contêineres Linux e Claude Code autenticado na assinatura.

```powershell
cd backend; npm ci; if (!(Test-Path .env)) { Copy-Item .env.example .env }
cd ../frontend; npm ci; cd ..
npm run dev:local
```

Abra http://localhost:5173. O comando inicia banco e Ollama em contêineres, aplica as migrações no banco local e inicia executor, API, fila e interface. Ctrl+C encerra os processos. Variáveis do processo prevalecem sobre o `.env`: o ambiente local não usa banco remoto.

Em `backend/.env`, defina `AUTH_SECRET`, `ADMIN_EMAIL`, `ADMIN_PASSWORD_HASH` e `EXPERIMENT_EMBEDDING_MODEL`. Para gerar o hash da senha (12 caracteres ou mais), dentro de `backend`:

```powershell
$adminPassword = Read-Host 'Senha administrativa' -AsSecureString
[System.Net.NetworkCredential]::new('', $adminPassword).Password | node scripts/hash-password.js
Remove-Variable adminPassword
```

## Uso

1. Cadastre o projeto (repositório e referência do código) e envie o documento de requisitos.
2. Em **Segmentos e regras**, importe os arquivos JSON, confira os avisos, faça a conferência por amostra e congele o conjunto.
3. Em **Avaliação humana**, feche o gabarito antes da primeira execução.
4. Em **Execuções**, configure as repetições. A fila processa uma execução por vez e retoma do último passo concluído.
5. Em **Avaliação humana**, importe o gabarito, crie as rodadas, distribua as planilhas e registre as decisões.
6. Exporte as tabelas das questões de pesquisa e os resultados do julgamento.

Os artefatos ficam em `backend/artifacts`. Faça cópia do banco e desse diretório ([procedimento](docs/BACKUP_PESQUISA.md)).

## Testes

```powershell
cd backend; npm test
cd ../executor; npm test
cd ../frontend; npm run lint; npm run build; npm run test:e2e
```

Os testes de integração e de navegador exigem `TEST_DATABASE_URL` apontando para um banco com pgvector e nome iniciado por `tcc_test_`; sem a variável, os de integração são ignorados. Nenhum deles chama o modelo. `npm run smoke:claude`, no backend, faz uma chamada real e consome cota da assinatura.

Os demais arquivos de `docs` registram versões anteriores da aplicação.
