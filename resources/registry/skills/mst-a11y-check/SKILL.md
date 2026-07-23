---
name: mst-a11y-check
description: Revisa acessibilidade básica de uma tela/componente — foco, labels, contraste, navegação por teclado — e lista correções concretas.
version: 1.0.0
---

# A11y check

Use esta skill quando o usuário pedir para revisar ou corrigir a acessibilidade de uma tela,
componente ou fluxo.

## Passos

1. Identifique todo elemento interativo (botão, link, input, item de lista clicável) e
   confirme que tem um nome acessível (texto visível, `aria-label` ou `label` associado) —
   nada de ícone sozinho sem alternativa textual.
2. Confirme que a ordem de tab segue a ordem visual/lógica da tela e que nenhum elemento
   interativo fica inacessível por teclado (funciona só com clique do mouse).
3. Verifique estado de foco visível — se o CSS remove o outline padrão, precisa haver um
   estilo de foco substituto igualmente perceptível.
4. Confirme contraste mínimo entre texto e fundo nos estados normal, hover e desabilitado
   (compare contra a paleta real do projeto, não um valor genérico).
5. Para conteúdo dinâmico (erro de formulário, toast, loading), confirme que a mudança é
   anunciada de forma acessível (região `aria-live` ou foco movido), não só visual.

## Checklist

- [ ] Todo elemento interativo tem nome acessível?
- [ ] A tela é 100% operável só com teclado?
- [ ] O foco atual é sempre visível?
- [ ] Contraste passa no estado normal e nos estados de interação?
- [ ] Conteúdo dinâmico relevante é anunciado, não só exibido?
