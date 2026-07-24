---
name: mst-acceptance-criteria
description: Transforma um objetivo vago em critérios de aceite verificáveis — Dado/Quando/Então com pelo menos um caso de borda, prontos para provar que a tarefa terminou.
version: 1.0.0
---

# Critérios de aceite verificáveis

Use esta skill antes de começar a codar (ou antes de delegar) qualquer tarefa cujo "pronto"
ainda esteja implícito na cabeça de quem pediu — objetivo sem critério vira "parece que
funciona", que não é verificação.

## Passos

1. Reescreva o objetivo como um resultado observável, no infinitivo, sem listar passos de
   implementação — "permitir X" ou "impedir Y", nunca "abrir o arquivo Z e mudar a função W".
2. Escreva de 3 a 7 critérios no formato `Dado <estado inicial> · Quando <ação> · Então
   <resultado observável>`. Cada um precisa ser checável por uma pessoa que não escreveu o
   código: rodando um comando, olhando uma tela, lendo uma resposta de API.
3. Inclua pelo menos um caso de borda (entrada vazia, permissão negada, rede fora, valor no
   limite) — caminho feliz sozinho não prova que a tarefa está pronta, só que ela existe.
4. Para cada critério, anote como ele seria verificado de fato (comando exato, tela exata) —
   um critério sem forma de verificar é uma frase bonita, não um critério.
5. Se dois critérios exigem comportamentos que se contradizem, resolva a contradição agora —
   não deixe pra quem for implementar decidir sozinho qual dos dois vale.

## Regras

- Nunca escreva um critério que só possa ser confirmado lendo o código-fonte — se não dá pra
  verificar rodando algo ou olhando uma saída, reescreva.
- Critério subjetivo ("parece profissional", "está bom") só é válido se vier nomeado com o
  que especificamente o tornaria inaceitável.

## Checklist

- [ ] Cada critério está no formato Dado/Quando/Então com um resultado observável?
- [ ] Existe pelo menos um caso de borda, não só o caminho feliz?
- [ ] Todo critério tem uma forma concreta de ser verificado (comando/tela/saída)?
- [ ] Nenhum critério depende de ler o código para saber se passou?
