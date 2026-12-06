<p align="center">
  <img src="build/brand/maestro-logo.png" alt="Maestro" width="420">
</p>

<p align="center">
  <b>Orquestre vários CLIs de IA num grid de terminais reais — mais orquestração multi-agente.</b>
</p>

<p align="center">
  <img alt="license" src="https://img.shields.io/badge/license-MIT-blue.svg">
  <img alt="platform" src="https://img.shields.io/badge/Windows%20%7C%20macOS%20%7C%20Linux-informational">
  <img alt="electron" src="https://img.shields.io/badge/Electron-42-47848F.svg">
</p>

<p align="center">
  <img src="docs/images/screenshot.png" alt="Maestro screenshot" width="900">
</p>

Maestro é um app desktop (Electron + React) para rodar e coordenar várias ferramentas de linha de comando de IA (Claude, Codex, Antigravity, etc.) lado a lado, em terminais de verdade. Inspirado no HiveTerm, é marca própria e open-source.

## ✨ Recursos

- **Grid de terminais reais** — múltiplos PTYs (node-pty + xterm.js) em layouts redimensionáveis (2 / 3 / 2×2).
- **Perfis de CLI + `maestro.yml`** — presets + perfis globais + por-projeto, com *workspace trust* estilo VS Code (spawns de origem-projeto só rodam em pastas confiáveis).
- **Discussões / orquestração** — engine que faz vários CLIs debaterem um tópico (decisão, brainstorm, review, plano, dev-squad) via invocações headless.
- **Queen (servidor MCP embutido)** — ferramentas MCP em loopback com autenticação bearer para agentes coordenarem terminais, discussões, sub-agentes, pins e notas.
- **Árvores de sub-agentes** — um agente pode spawnar filhos e aguardar conclusão; a sidebar mostra a hierarquia.
- **Painel Git** — status/diff/stage/commit/push/PR (via `git`/`gh`), com "Ask AI" para sugerir a mensagem de commit.
- **Busca de arquivos** — finder fuzzy (Ctrl/Cmd+P) e busca em conteúdo (Ctrl/Cmd+Shift+F), com realce de sintaxe via Shiki. Em repositórios Git, a busca usa as regras de exclusão do Git para arquivos não rastreados.
- **Pins & Notes** — checklist + scratchpad por-projeto, editáveis pela UI **ou** por agentes via MCP (atualiza ao vivo).
- **Confiabilidade** — auto-restart de terminal (cap + backoff), cascade-kill de sub-agentes, notificação nativa quando a IA **conclui uma tarefa** (sinal OSC/bell + inatividade, só em background).

## 📦 Instalação

### Windows (instalador)
Baixe o `Maestro-Setup-<versão>.exe` na página de [Releases](../../releases) e execute. O instalador adiciona o comando **`maestro`** ao PATH do usuário.

### Comando `maestro`
Depois de instalar, abra o Maestro, use a pasta atual como projeto ou informe outra pasta existente.

```sh
maestro
maestro .
maestro "pasta do projeto"
```

Um caminho relativo é resolvido a partir da pasta do terminal. Se nenhum dos caminhos informados apontar para uma pasta existente, o comando exibe uma mensagem de erro e retorna um código diferente de zero. Uma segunda invocação foca a janela existente e abre o projeto solicitado.

### A partir do código-fonte

Clone o repositório, instale as dependências com `npm ci` e gere o build com `npm run build`. Na raiz do checkout, `node bin/maestro.js` abre esse build. O launcher prepara o binário do Electron no primeiro uso se ele estiver ausente. Para fazer essa preparação antes de abrir o app, execute `npx --no-install install-electron`. Use `npm link` no checkout se também quiser disponibilizar o comando `maestro` pelo npm global.

## 🧩 `maestro.yml`

Coloque na raiz do projeto para definir perfis de CLI:

```yaml
version: 1
defaultProfile: claude
profiles:
  claude:
    command: claude
    autoStart: true
  codex:
    command: codex
  antigravity:
    command: agy
```

`version: 1` usa `profiles`. Em `version: 2`, use `profiles` ou `agents`. Cada perfil precisa de `command`, que deve estar no `PATH` ou apontar para um executável. `defaultProfile` indica o perfil do atalho Ctrl/Cmd+T. `autoStart: true` abre o perfil quando o projeto é carregado e considerado confiável. A interface oferece a opção de confiar na pasta.

## 🐝 Queen (MCP)

Com a Queen ativa, cada terminal recebe `MAESTRO_MCP_URL` e `MAESTRO_MCP_TOKEN` no ambiente. O servidor MCP local oferece operações para listar, abrir e escrever em terminais, iniciar discussões, criar sub-agentes e acessar pins e notas. O painel **Queen** mostra a URL, o token administrativo e um comando de conexão manual para Claude Code.

A credencial de cada terminal tem validade durante sua execução. Ao atualizar de uma versão que compartilhava a credencial administrativa com os terminais, copie o novo token do painel **Queen** para suas conexões manuais.

O Maestro prepara a conexão conforme o executável do terminal.

| CLI | Configuração |
|---|---|
| Claude Code | `--mcp-config` aponta para `mcp-maestro.json` no diretório de dados do aplicativo |
| Codex | Opções `-c mcp_servers.maestro.*` indicam a URL e a variável do token |
| OpenCode | `OPENCODE_CONFIG_CONTENT` fornece a configuração |
| Gemini | `.gemini/settings.json` na pasta de trabalho do terminal |
| Amp | `.amp/settings.json` na pasta de trabalho do terminal |
| Antigravity (`agy`) | `.agents/mcp_config.json` na pasta de trabalho do terminal |

Nas três últimas opções, o Maestro acrescenta uma regra ao `.gitignore` da pasta de trabalho antes de atualizar o arquivo de configuração e preserva configurações existentes que não consegue interpretar. O Antigravity recebe a credencial no arquivo de configuração. Os demais clientes a recebem por variável de ambiente.

## 🛠️ Desenvolvimento

| Script | O que faz |
|---|---|
| `npm run dev` | app em modo dev (HMR) |
| `npm run build` | build de produção (`out/`) |
| `npm run typecheck` | TypeScript estrito |
| `npm run test:unit` | testes unitários e de integração com Vitest |
| `npm run test:component` | componentes em Chromium headless com Vitest |
| `npm run test:e2e` | Electron com janela em CI, via Playwright |
| `npm run package` | gera artefatos da plataforma atual em `release/` |

**Stack:** Electron 42 · electron-vite · React 19 · TypeScript · Tailwind 4 · zustand · zod · node-pty · @xterm/xterm · @modelcontextprotocol/sdk.

Consulte a [arquitetura do projeto](docs/ARCHITECTURE.md) e o [guia de contribuição](CONTRIBUTING.md) para preparar o ambiente e executar os testes.

## 📥 Release / build de instaladores

`npm run package` gera os artefatos da plataforma atual. O workflow de release publica os artefatos de Windows, macOS e Linux em um GitHub Release quando recebe uma tag `v*`. [Workflow de release](.github/workflows/release.yml)

## 📄 Licença

[MIT](LICENSE) © 2026 Hadagalberto Junior.

Inclui o plugin NSIS [EnVar](https://github.com/GsNSIS/EnVar) (domínio público) para integração de PATH no instalador Windows.
