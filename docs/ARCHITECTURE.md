# Arquitetura do Maestro

O Maestro é um aplicativo desktop Electron para executar CLIs de IA lado a lado em terminais reais e coordenar o trabalho entre agentes. O aplicativo abre uma pasta de projeto, combina perfis predefinidos, globais e locais e só executa perfis definidos no `maestro.yml` quando a pasta é confiável.

## Pontos de entrada

- A partir do código-fonte, `bin/maestro.js` verifica o projeto e o build antes de iniciar o Electron. O instalador Windows coloca `maestro.cmd` em um subdiretório próprio no PATH. O processo principal mantém uma única instância e comunica o novo projeto ao renderer em invocações posteriores. [Launcher Node](../bin/maestro.js) · [Launcher Windows](../build/maestro.cmd)
- [`src/main/index.ts`](../src/main/index.ts) cria a janela, configura o projeto ativo, inicia os serviços e registra os canais IPC. [`ipcRouter.ts`](../src/main/ipcRouter.ts) verifica o remetente e valida os argumentos com os esquemas de [`src/shared/schemas.ts`](../src/shared/schemas.ts).
- [`src/preload/index.ts`](../src/preload/index.ts) expõe a API tipada `window.term` para a interface React. [`src/renderer/main.tsx`](../src/renderer/main.tsx) monta a interface, que usa Zustand para estado e xterm.js para renderizar o grid de terminais.

## Serviços e dados

- [`src/main/pty`](../src/main/pty) usa `node-pty` em um processo utilitário do Electron. O processo principal encaminha comandos e saída entre esse processo e o renderer.
- [`src/main/discussion`](../src/main/discussion) chama CLIs em modo headless. O motor em [`src/shared/discussion`](../src/shared/discussion) organiza turnos, sínteses e aprovações. [`src/main/queen`](../src/main/queen) atende clientes MCP no loopback com autenticação bearer e expõe operações de coordenação, terminais e dados do projeto.
- `src/main` também contém os serviços de busca e Git, missões e worktrees, catálogo, cron, provedores, histórico e telemetria. A telemetria lê logs locais de sessão dos CLIs compatíveis e mantém estimativas a partir da saída do terminal.
- O `maestro.yml` fica na raiz do projeto. Se ele for ilegível ou inválido, o aplicativo exibe os problemas de configuração e mantém disponíveis os perfis globais e predefinidos. Configurações, discussões e outros dados do aplicativo usam arquivos JSON de `electron-store` na pasta `userData` do Electron. O histórico usa JSONL e o scrollback usa arquivos próprios nessa mesma pasta. As chaves dos provedores são cifradas com `safeStorage`.

## Build e testes

`npm run dev` executa o aplicativo com HMR. `npm run build` usa [`electron.vite.config.ts`](../electron.vite.config.ts) para gerar os bundles do processo principal, do processo utilitário, do preload e do renderer em `out/`. `npm run preview` abre esse build localmente.

O Vitest executa testes unitários e de integração em Node e testes de componentes em Chromium headless. Em CI, o Playwright inicia o build do Electron e exercita os fluxos completos com projetos e CLIs de teste. [Guia de contribuição](../CONTRIBUTING.md#verificações-locais)

Os planos e designs de junho de 2026 registram as propostas originais do projeto. Cada documento está identificado como histórico. [Arquivo de planos e designs](superpowers) · [Auditoria de dezembro de 2026](AUDIT-2026-12.md)
