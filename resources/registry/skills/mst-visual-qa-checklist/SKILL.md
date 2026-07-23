---
name: mst-visual-qa-checklist
description: Checklist de QA visual para uma mudança de UI — estados, larguras, dados extremos — complementar à validação funcional.
version: 1.0.0
---

# Visual QA checklist

Use esta skill depois de implementar ou alterar uma tela/componente, antes de considerar a
mudança pronta — complementa (não substitui) testes funcionais.

## Passos

1. Execute o fluxo de fato no ambiente disponível (app/preview real), não apenas leia o
   código — quebra de layout raramente é visível só no JSX/HTML.
2. Passe pelos estados que costumam ficar de fora do caminho feliz: vazio, carregando, erro,
   sucesso, desabilitado.
3. Teste com dados extremos: texto muito longo (trunca ou quebra o layout?), lista vazia,
   lista com 1 item, lista com muitos itens (paginação/scroll se aplicável), valores nulos.
4. Teste nas larguras que o resto do projeto já suporta (mobile, tablet, desktop) — não só o
   tamanho em que a tela foi desenhada.
5. Confirme que o elemento de maior prioridade na tela continua sendo o mais chamativo depois
   da mudança (hierarquia visual não regrediu).
6. Se o projeto suporta tema claro/escuro, confirme os dois — um contraste ruim aparece
   frequentemente só em um dos dois temas.

## Checklist

- [ ] Todos os estados (vazio/carregando/erro/sucesso) foram vistos de fato, não só lidos?
- [ ] Dados extremos (texto longo, listas vazias/grandes) não quebram o layout?
- [ ] A tela funciona nas larguras suportadas pelo projeto?
- [ ] Tema claro e escuro (quando aplicável) foram checados?
