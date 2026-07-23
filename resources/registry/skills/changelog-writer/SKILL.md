---
name: changelog-writer
description: Gera ou atualiza entradas de CHANGELOG a partir dos commits/PRs de um período, agrupadas por tipo.
version: 1.0.0
---

# Changelog writer

Use esta skill quando o usuário pedir para gerar ou atualizar um CHANGELOG.

## Passos

1. Determine o intervalo (última tag até HEAD, ou datas/PRs indicados pelo usuário) com
   `git log <ultima-tag>..HEAD --oneline` (ou equivalente).
2. Agrupe as entradas por categoria: Added, Changed, Fixed, Removed, Deprecated, Security
   (formato "Keep a Changelog") — ou pelos tipos de Conventional Commits se o repo já os usa
   (feat → Added/Changed, fix → Fixed, etc.).
3. Escreva cada linha do ponto de vista do usuário final (o que ele percebe), não do
   implementador — "corrige X" em vez de "refatora função Y".
4. Ignore commits puramente internos (chore/ci/test) a menos que o usuário peça o contrário.
5. Preserve o formato/estilo já existente no CHANGELOG do projeto em vez de impor um novo.

## Checklist

- [ ] Cada entrada é compreensível sem olhar o código?
- [ ] Duplicatas/commits de merge foram filtrados?
- [ ] A versão/data do topo do arquivo foi atualizada (se aplicável)?
