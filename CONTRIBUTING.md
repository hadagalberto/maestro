# Contribuindo com o Maestro

## Preparação

Use Node.js 24, que é a versão usada em CI, e tenha o Git no `PATH`. Clone o repositório e, na raiz do checkout, execute `npm ci` para instalar as versões do lockfile.

Para preparar os testes de componentes, execute `npx --no-install playwright install chromium`. No Ubuntu, use `npx --no-install playwright install --with-deps chromium` se precisar instalar também as bibliotecas do sistema. Os testes usam o Chromium em modo headless.

## Verificações locais

| Comando | Verificação |
|---|---|
| `npm run typecheck` | Checa os tipos do processo principal, preload, renderer e código compartilhado |
| `npm run build` | Gera a aplicação em `out/` sem abrir uma janela |
| `npm run test:unit` | Executa os testes de lógica e de integração em Node.js, com Electron simulado quando necessário |
| `npm run test:component` | Exercita os componentes React em Chromium headless |

O projeto não tem uma tarefa de lint nem de formatação. Siga o estilo dos arquivos que alterar e execute `npm run typecheck` antes de enviar mudanças.

Os testes usam dados sintéticos, diretórios temporários, CLIs simuladas e serviços em memória ou loopback. Instale as dependências e o navegador antes de rodar a suíte offline. Use `npm run dev` para desenvolvimento interativo com HMR quando puder abrir uma janela do aplicativo.

O GitHub Actions executa as verificações no Ubuntu e no Windows em `push`, `pull_request` e `workflow_dispatch`. Os testes que exigem uma janela do Electron ficam no CI. O workflow prepara o binário com `npx --no-install install-electron` e executa `npm run test:e2e` no Windows e `xvfb-run -a npm run test:e2e` no Ubuntu. [Workflow de testes](.github/workflows/test.yml)

## Estrutura

| Caminho | Conteúdo |
|---|---|
| `bin/`, `build/` | Launcher do checkout, recursos e integração com o instalador |
| `src/main/` | Processo principal, IPC, serviços, Queen MCP e host de PTYs |
| `src/preload/` | API que conecta o renderer ao processo principal |
| `src/renderer/` | Interface React, estado e componentes de terminal |
| `src/shared/` | Tipos, esquemas e lógica compartilhada |
| `resources/registry/` | Catálogo distribuído com o app |
| `e2e/`, `test-support/` | Fluxos completos, fixtures e utilitários de teste |

Os testes unitários e de componentes ficam próximos do código que exercitam. [Arquitetura](docs/ARCHITECTURE.md)
