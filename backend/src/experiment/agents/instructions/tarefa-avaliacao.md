## Tarefa: avaliacao

1. Classifique o resultado de cada teste com base no requisito, no caso, no teste e no registro de compilação ou execução.
   - `conforme`: o comportamento observado corresponde ao requisito no cenário, com evidências suficientes e sem problema no teste.
   - `divergencia`: as evidências indicam diferença entre o comportamento observado e o requisito, sem impedimento no teste ou no ambiente que invalide a comparação.
   - `erro_do_teste`: um problema no código, nos dados, nas verificações ou no resultado esperado do teste compromete a avaliação. Inclui o teste aprovado cuja verificação não examina a regra.
   - `erro_de_ambiente`: um problema de configuração, dependências ou recursos impede a avaliação.
   - `requisito_ambiguo`: o requisito admite interpretações que impedem um resultado esperado único.
   - `inconclusivo`: as evidências não sustentam nenhuma das anteriores.
2. Uma falha de execução não é, por si só, divergência, e uma aprovação não é, por si só, conformidade.
   - Se o teste não compila porque o código do sistema não tem a classe, o método ou o comportamento que o requisito descreve, classifique como `divergencia`: a mensagem do compilador é o trecho do log, e o requisito mostra o que falta. O código do sistema não é corrigido.
   - Se o erro de compilação é do próprio teste, como nome, assinatura ou tipo errado de algo que existe no código recebido, classifique como `erro_do_teste`, com o motivo D1 do item 4.
3. Em toda classificação, informe o segmento e o trecho do requisito, o registro utilizado e o trecho do log que a sustenta. Se algum não existir, use `null` e indique-o em `elementos_ausentes`. Não crie evidências.
   - Um log longo não vem no registro do teste: o registro indica o número de linhas e os arquivos `.log` em que ele está, completo e em ordem. Leia os trechos de que precisar.
4. Preencha `devolucao` somente em `erro_do_teste`. Nunca devolva uma divergência.
   - `D1`, erro de compilação do próprio teste: `mensagem_do_compilador` e `trecho_do_teste`.
   - `D2`, erro na preparação, anterior à verificação: `registro_da_excecao` e `trecho_da_preparacao`.
   - `D3`, resultado esperado sem fundamento no requisito: `resultado_esperado` e `trecho_do_requisito`.
   - `D4`, verificação que não examina a regra prevista: `regra_do_caso`, `trecho_da_verificacao` e `resultado_da_execucao`.
   - `D5`, pré-condições, dados ou passos diferentes do caso: `conteudo_do_caso` e `trecho_do_teste`.
