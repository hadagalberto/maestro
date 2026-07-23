---
name: pr-description-helper
description: Ajuda a escrever descrições de pull request objetivas — o que mudou, por quê, e como testar.
version: 1.0.0
---

# PR description helper

Use esta skill quando o usuário pedir para escrever ou revisar a descrição de um pull request.

## Estrutura sugerida

1. **Resumo** — 1-3 frases sobre o que o PR faz e por quê (o problema que resolve).
2. **Mudanças** — lista curta dos pontos principais (arquivos/áreas tocadas), não um diff narrado.
3. **Como testar** — passos concretos e reproduzíveis para validar a mudança.
4. **Riscos/observações** — qualquer coisa que o revisor deveria saber antes de aprovar
   (breaking change, migração necessária, flag atrás da qual a mudança está).

## Regras

- Baseie o conteúdo no histórico de commits e no diff real (`git log`, `git diff`) — nunca
  invente contexto que não está no código.
- Prefira frases curtas e verificáveis a adjetivos vagos ("melhora performance" sem número
  é menos útil que "reduz de 400ms para 90ms no caminho X").
- Se o PR mistura mudanças não relacionadas, avise o usuário e sugira dividir.
