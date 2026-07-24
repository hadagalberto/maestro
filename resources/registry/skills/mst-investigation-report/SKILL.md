---
name: mst-investigation-report
description: Escreve um relatório de investigação com evidência real (arquivo:linha, saída de comando) em vez de afirmação — para tarefas cujo entregável é conhecimento, não diff.
version: 1.0.0
---

# Relatório de investigação

Use esta skill ao concluir uma investigação (onde algo vive, por que algo quebra, qual das
opções é viável) — quando o entregável é uma resposta com prova, não uma mudança de código.

## Passos

1. Repita a pergunta exata que foi feita, no topo do relatório — quem lê precisa saber, sem
   adivinhar, se a resposta cobre o que foi pedido.
2. Para cada afirmação, cite a evidência que a sustenta: caminho de arquivo com linha, comando
   executado com a saída relevante colada, ou trecho literal de log/erro. Uma afirmação sem
   evidência anexada é uma hipótese, não um fato — marque-a como tal.
3. Separe claramente "confirmado" (tem evidência) de "hipótese" (ainda não verificado) — nunca
   deixe os dois no mesmo tom de certeza.
4. Se a investigação chegou a mais de uma opção possível, liste cada uma com o trade-off
   concreto, em vez de escolher uma silenciosamente e só mencionar as outras de passagem.
5. Se a resposta for "não dá para saber sem X" (acesso, execução real, dado que não existe no
   repo), isso é uma entrega válida — declare exatamente o que falta e por quê, em vez de
   forçar uma resposta especulativa.
6. Feche com a implicação prática: o que essa resposta muda para quem vai decidir ou codar em
   seguida — o relatório existe para alimentar uma decisão, não para exibir a investigação.

## Regras

- Proibido editar qualquer arquivo durante uma investigação — o papel é ler e responder, não
  corrigir; se encontrar algo que precisa de correção, isso vira outra tarefa, registrada no
  relatório, não uma edição feita no meio da investigação.
- Nunca apresente como fato algo que só foi lido em documentação/comentário sem confirmar no
  código real — comentário e código divergem com frequência.

## Checklist

- [ ] A pergunta original está reproduzida no topo do relatório?
- [ ] Toda afirmação tem evidência anexada (arquivo:linha ou saída de comando)?
- [ ] Confirmado e hipótese estão visualmente/textualmente separados?
- [ ] Nenhum arquivo foi editado durante a investigação?
- [ ] O relatório termina dizendo o que essa resposta muda na prática?
