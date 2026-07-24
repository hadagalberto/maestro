---
name: mst-delegation-briefing
description: Escreve um briefing de delegação completo para outro agente/subagente — objetivo, escopo, verificação e entregável — em vez de repassar o pedido original sem tradução.
version: 1.0.0
---

# Briefing de delegação

Use esta skill sempre que for delegar trabalho para outro agente (subagente, worker, squad)
em vez de fazer você mesmo. Repassar o pedido original bruto obriga quem recebe a adivinhar
o que importa; um briefing traduzido evita retrabalho e perguntas no meio da execução.

## Passos

1. Separe contexto de instrução: uma a três frases sobre o estado atual e por que ele
   incomoda, deixando claro que isso é pano de fundo, não algo a ser feito literalmente.
2. Declare o objetivo como resultado observável — o que muda quando terminar, não a lista de
   passos (o *como* é do agente que recebe o briefing, não seu).
3. Delimite o escopo: quais arquivos/módulos provavelmente mudam, e o que está
   explicitamente fora — "não fazer" evita que o agente resolva mais do que foi pedido.
4. Liste as restrições reais: um padrão do repo a seguir (aponte um exemplo concreto), um
   limite técnico, algo que não pode regredir.
5. Escreva o comando exato de verificação e a saída esperada — nunca "rodar os testes";
   escreva o comando literal que qualquer um poderia colar no terminal.
6. Defina o formato do entregável: o que volta pra você (diff, relatório, resposta) e o que
   cada campo dele precisa conter.
7. Se a tarefa tiver risco (auth, pagamento, dado de cliente, produção, segredo), marque
   explicitamente o que o agente pode fazer sem perguntar, o que precisa confirmar antes, e o
   que nunca deve fazer.

## Regras

- Um briefing sem critério de verificação está incompleto — "parece que funciona" não é
  verificação, é aposta.
- Nunca copie o pedido original palavra por palavra como se fosse o briefing — se o pedido já
  tinha tudo isso claro, o passo 1-7 confirma; se não tinha, o trabalho de tradução é o valor
  desta skill.

## Checklist

- [ ] O objetivo está separado do contexto e escrito como resultado, não como passos?
- [ ] O escopo diz o que está dentro E o que está fora?
- [ ] A verificação é um comando/passo concreto, não uma afirmação de intenção?
- [ ] O formato do entregável está definido antes do agente começar?
- [ ] Se há risco, o que é permitido/pergunta/proibido está explícito?
