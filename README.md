# Requisita

Aplicação do TCC **"Análise de Requisitos e Testes de Software com Inteligência Artificial Generativa: Uma Abordagem Multiagente"**. Executa o experimento que compara duas configurações, centralizada e multiagente, na análise de requisitos, na elaboração de casos e testes unitários, na execução isolada e na avaliação dos resultados.

## Partes

| Parte | Função |
| --- | --- |
| [backend](backend/README.md) | API e fila do experimento ([módulo](backend/src/experiment/README.md)) |
| [frontend](frontend/README.md) | Interface do pesquisador |
| [executor](executor/README.md) | Compila e executa cada teste em um contêiner próprio |
| [database](database/README.md) | Migrações |
| [shared](shared/README.md) | Protocolo e obtenção do código usados pelo backend e pelo executor |
| [scripts](scripts/README.md) | Ambiente local e utilitários |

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
3. Em **Execuções**, configure as execuções. A fila processa uma execução por vez e retoma do último passo concluído.
4. Em **Avaliação humana**, crie as rodadas, distribua as planilhas aos especialistas e registre as decisões dos itens sem maioria.
5. Exporte as tabelas das questões de pesquisa e os resultados do julgamento.

Os artefatos ficam em `backend/artifacts`, e os dados do banco, no volume Docker `tcc-experiment-db`. Faça cópia dos dois: o banco guarda só as referências e os hashes dos artefatos.

## Testes

```powershell
cd backend; npm test
cd ../executor; npm test
cd ../frontend; npm run lint; npm run build; npm run test:e2e
```

Os testes de integração e de navegador exigem `TEST_DATABASE_URL` apontando para um banco com pgvector e nome iniciado por `tcc_test_`; sem a variável, os de integração são ignorados. Nenhum deles chama o modelo. `npm run smoke:claude`, no backend, faz uma chamada real e consome cota da assinatura.

## Relação com o TCC

Os prompts e os esquemas congelados, as cópias anonimizadas dos projetos avaliados, os modelos dos termos e as matrizes de rastreabilidade das execuções estão no repositório de [materiais suplementares](https://github.com/lucaasbonfim/tcc-materiais-suplementares).

O texto do TCC e os materiais suplementares citam três commits desta aplicação pelos identificadores que eles tinham no repositório de trabalho. Antes da publicação, o histórico foi reescrito para retirar de três arquivos de teste os nomes dos sistemas avaliados, que o trabalho mantém anônimos. A reescrita mudou o identificador de 46 commits. A autoria, as datas, as mensagens e o restante do código são os mesmos.

| Citado no TCC | Neste repositório | Conteúdo |
| --- | --- | --- |
| `38fe9a1` | [`3e6cac9`](https://github.com/lucaasbonfim/tcc/commit/3e6cac94d00cd508e17ad41931f023d82e50f3dd) | Instruções dos agentes congeladas antes das execuções de avaliação |
| `4b0d29d` | [`8c61576`](https://github.com/lucaasbonfim/tcc/commit/8c61576163867475598cfcf88d6ec1acaf35473d) | Unidade de recuperação com `package` e imports de cada classe |
| `28a06c9` | [`1d8c903`](https://github.com/lucaasbonfim/tcc/commit/1d8c903b4d070844d4f06dabe19149ae649e2a88) | Limite de saída das chamadas ao modelo. Versão usada nas execuções de avaliação |

Os commits posteriores a `1d8c903` só alteram a documentação.
