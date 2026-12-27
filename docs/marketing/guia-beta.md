# Primeiro beta: 10 a 20 pessoas

**O que queremos saber:** a pessoa consegue rodar código, salvar, convidar alguém e voltar outro dia?

## Quem convidar

- 10 a 20 pessoas, em pares que já se conhecem, para testar edição e chamada juntas.
- Mistura de quem nunca programou, quem já programa um pouco e, se der, um professor com uma turma pequena.
- Pelo menos metade no celular e algumas em rede móvel.
- Maiores de 18 anos nesta primeira rodada. Turma com menores só com autorização da escola e dos responsáveis.

## Antes de começar

- [ ] Migrações pendentes revisadas e aplicadas por quem administra o projeto ([relatório](../CODIT_NEXT_REPORT.md)).
- [ ] Um contato para dúvidas, com horário combinado.
- [ ] Todos sabem que é um teste, que podem parar quando quiserem e que podem apagar a conta em `/conta`.

## Roteiro de uma semana

| Dia | Convite para a pessoa | O que observar |
| --- | --- | --- |
| 1 | Abra `/demo`, mude o código e rode. Depois crie a conta e salve. | Onde trava antes do primeiro resultado |
| 1 | Faça uma lição inteira. | Se entende o erro do teste e acha as dicas |
| 2–3 | Convide seu par e editem o mesmo projeto. Façam uma chamada de 5 minutos. | Som, vídeo, reconexão, quem não consegue entrar |
| 4–7 | Nada. Não mande lembrete. | Quem volta por conta própria |

## Mensagem de convite

> Estou testando o Codit, um site para aprender a programar escrevendo código. Topa usar por uma semana? Leva uns 20 minutos no primeiro dia. Quero saber onde você trava, então pode criticar à vontade. Dá para começar sem conta: https://codit-omega.vercel.app/demo

## Formulário opcional

Sem nome nem e-mail obrigatório. Cinco perguntas bastam:

1. O que você tentou fazer primeiro? Conseguiu?
2. Onde você travou ou ficou em dúvida?
3. Usou no celular, no computador ou nos dois?
4. Convidou alguém? Se não, por quê?
5. Você voltaria na semana que vem? O que faria você voltar?

Avise no topo: "Não escreva senhas nem dados de outras pessoas. As respostas ficam com a equipe do Codit e são apagadas em 90 dias."

## Métricas

`metricas-beta.sql` calcula tudo com o que o banco já guarda, sem rastreador novo, e devolve só totais.

| Métrica | Conta quando |
| --- | --- |
| Rodou código | Enviou uma lição ou salvou um projeto |
| Salvou | Tem pelo menos um projeto |
| Trouxe alguém | Amizade aceita, convite de projeto aceito ou entrada em turma |
| Voltou | Fez algo entre 1 e 7 dias depois de criar a conta |

Quem usa a demonstração sem conta não aparece, porque nada dela é enviado. Com 10 a 20 pessoas, porcentagem engana: olhe os números absolutos e leia as respostas.

## Quando seguir em frente

Sugestão para decidir a próxima rodada, a ajustar com o que o beta mostrar:

- Pelo menos 8 de cada 10 pessoas rodam código sem ajuda.
- Nenhum relato de trabalho perdido. Um só já interrompe a divulgação até a correção.
- Pelo menos metade dos pares consegue editar junto e conversar por chamada.
- Alguém volta sem ser lembrado, e sabemos dizer por quê.
