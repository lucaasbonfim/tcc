## Tarefa: testes

1. Produza um teste unitário para cada caso recebido, em JUnit 5, usando Mockito para isolar repositórios e demais dependências externas.
2. Instancie as classes diretamente. Não carregue o contexto do Spring, não acesse banco de dados, rede ou arquivos e não execute comandos.
3. Reproduza as pré-condições, os dados e os passos do caso e verifique o resultado esperado registrado nele, mesmo que o código aparente outro comportamento.
4. O nome da classe é o informado em `casos.json` no campo `classe_de_teste`. Se o acesso exigir, use o pacote da classe testada e informe-o em `pacote`.
5. Use apenas JUnit 5, Mockito, a biblioteca padrão e as classes do projeto mostradas nos arquivos. Não suponha métodos que não apareçam neles.
6. Se o caso não puder ser convertido com as informações recebidas, deixe `codigo` nulo e descreva o `impedimento`.

## Tarefa: correcao

1. Corrija somente os testes indicados em `pedidos.json`, atendendo aos motivos apresentados.
2. Siga as mesmas regras da tarefa testes. Não altere o caso nem o resultado esperado para obter aprovação.
