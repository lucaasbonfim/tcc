# Executor

Serviço separado da API que compila e executa os testes unitários produzidos pelos agentes. O código dos projetos avaliados só roda dentro de contêineres Docker criados por ele, nunca nos processos da API ou da fila. O executor não acessa o banco, não lê o `.env` do backend e não chama modelo de linguagem.

`npm run dev:local`, na raiz, constrói as imagens, grava a política e o token em `.local/executor-dev` e inicia o serviço em `127.0.0.1:8091`. Para usar só o executor, também na raiz: `npm run executor:setup` e `npm run executor:local`.

## Como um teste é executado

1. A API pede a imagem de um projeto e informa o repositório no GitHub e o commit de 40 caracteres. O executor obtém exatamente esse commit, sem executar nada do projeto.
2. Um contêiner Maven copia as dependências declaradas no `pom.xml` (`dependency:copy-dependencies`, escopo `runtime`). Esse é o único passo com rede, e nele só o `pom.xml` é montado, em modo de leitura.
3. A imagem do projeto é construída sem rede, sobre a imagem Java do executor. O `javac` compila `src/main/java` com o processamento de anotações ligado, necessário ao Lombok, e `src/main/resources` é copiado. Os testes que já existiam no projeto não entram na imagem.
4. Cada teste roda em um contêiner novo dessa imagem. O executor recebe o nome da classe e o código, confere o SHA-256, compila o teste contra o projeto e as bibliotecas de teste e o executa com o `ResearchJUnitRunner`.
5. O contêiner é removido no fim, inclusive depois de tempo esgotado ou cancelamento. Se a remoção falhar, o executor deixa de aceitar trabalhos.

A imagem é preparada uma vez por versão do projeto e identificada pelo hash do commit, da imagem base, da imagem Maven, do `pom.xml`, das fontes, dos recursos, das dependências, das bibliotecas de teste, do runner e do Dockerfile. Só são aceitos projetos Maven de módulo único, com o `pom.xml` na raiz do repositório ou em uma única pasta de primeiro nível.

Os testes rodam um por vez, para que a medição de um não sofra interferência de outro. A fila aceita até 64 pedidos.

## Ambiente dos testes

| Item | Versão | Onde está fixado |
| --- | --- | --- |
| Eclipse Temurin (JDK 21) | imagem fixada por digest | `images/java-lock.json` |
| JUnit Platform Console Standalone | 1.11.4 | `images/java-lock.json` |
| Mockito (core e JUnit Jupiter) | 5.17.0 | `images/java-test-libraries.json` |
| Byte Buddy e Objenesis | 1.15.11 e 3.3 | `images/java-test-libraries.json` |

Os arquivos baixados são conferidos por SHA-256 antes de entrar na imagem.

## Limites de cada contêiner de teste

| Recurso | Valor |
| --- | --- |
| CPU | 1 |
| Memória | 256 MiB, sem swap |
| Processos | 64 |
| Arquivos abertos | 1.024 |
| Tempo | 60 s |
| Saída | 2 MiB |
| `/work` e `/tmp` | 64 MiB e 16 MiB, em memória e sem permissão de execução |

O contêiner roda sem rede, com a raiz somente leitura, como usuário 1000, sem capacidades e com `no-new-privileges`. O runner confere esses controles de dentro do contêiner, e o resultado só é aceito quando todos foram confirmados. Uma execução pode pedir outros limites, dentro das faixas definidas em `src/docker.js`.

## Resultado

O trabalho termina em uma destas situações: `executed`, `no_tests`, `compilation_error`, `timeout`, `resource_limit`, `invalid_report`, `cancelled` ou `infrastructure_error`. Cada método de teste recebe `passed`, `failed`, `test_error`, `skipped` ou `inconclusive`. O executor registra o que observou e não decide se há defeito no projeto. Essa classificação cabe ao agente avaliador e, depois, aos especialistas.

## Protocolo

Todas as rotas exigem `Authorization: Bearer TOKEN`.

| Método | Caminho | Uso |
| --- | --- | --- |
| GET | `/v1/health` | Situação do isolamento e das imagens |
| POST | `/v2/images` | Pedir a imagem de um projeto (`repository_url`, `commit_sha`) |
| GET | `/v2/images/:id` | Acompanhar a preparação: `preparing`, `ready` ou `failed` |
| POST | `/v2/tests` | Enviar um teste (`job_id`, `image_id`, classe, código e SHA-256) |
| GET | `/v2/tests/:job_id` | Consultar o resultado |
| DELETE | `/v2/tests/:job_id` | Cancelar |

Repetir um pedido com o mesmo `job_id` e o mesmo conteúdo não cria outro trabalho. O mesmo `job_id` com outro conteúdo é recusado.

As rotas `/v1/jobs` pertencem ao protocolo anterior, que recebia um pacote de arquivos e usava as imagens `node-test/v2` e `java-junit/v1`. Elas continuam no código e nos testes, mas o experimento usa só o protocolo `v2`.

## Perfis de isolamento

| Perfil | Uso |
| --- | --- |
| `docker-desktop-dev` | Computador do pesquisador, com Docker Desktop. Escuta só em `127.0.0.1` e marca os resultados com `development_only`. É o perfil criado por `npm run dev:local` |
| `dedicated-vm` | Máquina virtual Linux dedicada, com Docker rootless, cgroups v2 e TLS. Exige uma política escrita a partir de `policy.example.json` |

Na inicialização, o executor confere o perfil, as imagens e os limites. Se alguma conferência falha, ele sobe bloqueado e recusa trabalhos.

Variáveis de ambiente: `EXECUTOR_TOKEN` (32 caracteres ou mais), `EXECUTOR_POLICY_FILE`, `EXECUTOR_JOURNAL_DIR`, `EXECUTOR_PROJECT_JOURNAL_DIR`, `EXECUTOR_BIND`, `EXECUTOR_PORT` (8091 por padrão), `EXECUTOR_TLS_CERT` e `EXECUTOR_TLS_KEY`.

## Testes

```powershell
npm test
```

Os testes usam fontes sintéticas e um Docker simulado. Não iniciam contêineres nem executam código de projetos.

`npm run smoke:project` faz a verificação com Docker real: prepara a imagem de um projeto Spring sintético, com Lombok e Mockito, e executa testes nela. `npm run smoke:runtime` e `npm run smoke:java` verificam as imagens do protocolo anterior e pedem a imagem em `EXECUTOR_SMOKE_IMAGE`.
