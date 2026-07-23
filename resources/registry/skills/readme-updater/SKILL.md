---
name: readme-updater
description: Mantém o README sincronizado com o estado real do código — comandos, dependências e instruções de setup.
version: 1.0.0
---

# README updater

Use esta skill quando o usuário pedir para revisar, atualizar ou corrigir o README.

## Passos

1. Leia o README atual por completo antes de propor qualquer mudança.
2. Verifique cada afirmação verificável contra o repo real: scripts em `package.json`
   (ou equivalente), variáveis de ambiente citadas em código, comandos de setup/build/test.
3. Corrija instruções desatualizadas (comando renomeado, dependência trocada, passo que
   não existe mais) em vez de reescrever seções que já estão corretas.
4. Ao adicionar uma seção nova, siga o tom e a estrutura do resto do documento.
5. Nunca documente um comportamento que você não confirmou lendo o código/config correspondente.

## Checklist

- [ ] Todo comando citado existe de fato no projeto (rodou ou confirmou no arquivo de scripts)?
- [ ] Pré-requisitos (versão de runtime, ferramentas externas) estão corretos e completos?
- [ ] Links internos (para outros docs/arquivos) ainda apontam para caminhos existentes?
