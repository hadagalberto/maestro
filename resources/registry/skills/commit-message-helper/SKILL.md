---
name: commit-message-helper
description: Ajuda a escrever mensagens de commit claras no padrão Conventional Commits, a partir do diff das mudanças.
version: 1.0.0
---

# Commit message helper

Use esta skill quando o usuário pedir para escrever ou revisar uma mensagem de commit.

## Passos

1. Rode `git diff --staged` (ou `git diff` se nada estiver staged) para entender a mudança real.
2. Classifique o tipo: `feat`, `fix`, `refactor`, `docs`, `test`, `chore`, `perf` ou `style`.
3. Escreva um assunto no imperativo, até ~72 caracteres: `tipo(escopo opcional): o que mudou`.
4. Se a mudança não for óbvia só pelo assunto, adicione um corpo curto explicando o *porquê*,
   não o *como* (o diff já mostra o como).
5. Nunca invente escopo ou tipo que não reflita o diff real — leia o conteúdo antes de decidir.

## Checklist antes de propor a mensagem

- [ ] O assunto descreve o efeito da mudança, não a implementação?
- [ ] O tipo escolhido bate com o que o diff realmente faz?
- [ ] Mudanças não relacionadas foram deixadas de fora (sugerir split se necessário)?
