# Arquitetura do Maestro

O Maestro é um aplicativo desktop Electron para executar CLIs de IA lado a lado em terminais reais e coordenar o trabalho entre agentes. O aplicativo abre uma pasta de projeto, combina perfis predefinidos, globais e locais e só executa perfis definidos no `maestro.yml` quando a pasta é confiável.

## Pontos de entrada

- [`bin/maestro.js`](../bin/maestro.js) abre o Electron e encaminha os argumentos do comando `maestro`. O processo principal mantém uma única instância e abre o projeto solicitado em invocações posteriores.
- [`src/main/index.ts`](../src/main/index.ts) cria a janela, configura o projeto ativo, inicia os serviços e registra os canais IPC. [`ipcRouter.ts`](../src/main/ipcRouter.ts) verifica o remetente e valida os argumentos com os esquemas de [`src/shared/schemas.ts`](../src/shared/schemas.ts).
- [`src/preload/index.ts`](../src/preload/index.ts) expõe a API tipada `window.term` para a interface React. [`src/renderer/main.tsx`](../src/renderer/main.tsx) monta a interface, que usa Zustand para estado e xterm.js para renderizar o grid de terminais.

## Serviços e dados

- [`src/main/pty`](../src/main/pty) usa `node-pty` em um processo utilitário do Electron. O processo principal encaminha comandos e saída entre esse processo e o renderer.
- [`src/main/discussion`](../src/main/discussion) chama CLIs em modo headless. O motor em [`src/shared/discussion`](../src/shared/discussion) organiza turnos, sínteses e aprovações. [`src/main/queen`](../src/main/queen) atende clientes MCP no loopback com autenticação bearer e expõe operações de coordenação, terminais e dados do projeto.
- `src/main` também contém os serviços de busca e Git, missões e worktrees, catálogo, cron, provedores, histórico e telemetria. A telemetria lê logs locais de sessão dos CLIs compatíveis e mantém estimativas a partir da saída do terminal.
- O `maestro.yml` fica na raiz do projeto. Configurações, discussões e outros dados do aplicativo usam arquivos JSON de `electron-store` na pasta `userData` do Electron. O histórico usa JSONL e o scrollback usa arquivos próprios nessa mesma pasta. As chaves dos provedores são cifradas com `safeStorage`.

## Build e testes

`npm run dev` executa o aplicativo com HMR. `npm run build` usa [`electron.vite.config.ts`](../electron.vite.config.ts) para gerar os bundles do processo principal, do processo utilitário, do preload e do renderer em `out/`. `npm run preview` abre esse build localmente.

O Vitest executa testes unitários e de integração, além dos testes de componentes em Chromium. O Playwright inicia o build do Electron e exercita os fluxos completos com projetos e CLIs de teste. Instruções de execução no [README](../README.md#testes).
