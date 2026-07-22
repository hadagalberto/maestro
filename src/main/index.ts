import { app, BrowserWindow, Menu, session, Notification } from 'electron'
import { join } from 'node:path'
import { writeFileSync, rmSync } from 'node:fs'
import { ConfigStore } from './configStore'
import { ScrollbackStore } from './scrollbackStore'
import { PtyHostBridge } from './ptyHostBridge'
import { ProjectManager } from './projectManager'
import { registerIpc, makeSenderGuard } from './ipcRouter'
import { DiscussionStore } from './discussion/discussionStore'
import { DiscussionRunner } from './discussion/discussionRunner'
import { CliAdapter } from './discussion/cliAdapter'
import { isTrusted } from './trust'
import { startQueen, type QueenHandle } from './queen/server'
import { QueenAuth } from './queen/auth'
import { autoUpdater } from 'electron-updater'
import { RendererBridge } from './queen/rendererBridge'
import { Mailbox } from './queen/mailbox'
import { AgentTree } from './queen/agentTree'
import { QueenStore } from './queen/queenStore'
import { HandoffStore } from './queen/handoffStore'
import { SquadRuntime } from './queen/squadRuntime'
import { WakeWriter } from './queen/wake'
import { BriefingInjector } from './queen/briefing'
import { GitService } from './git/gitService'
import { FileService } from './files/fileService'
import { PinsStore } from './pins/pinsStore'
import { MissionStore } from './missions/missionStore'
import { WorktreeService } from './git/worktreeService'
import { discussionEventChannel, type ProjectState } from '@shared/ipc'
import type { QueenInfo } from '@shared/queen'
import { randomUUID } from 'node:crypto'
import { projectPathFromArgs, userArgs } from './cliArgs'
import { applyMcp } from './mcp/inject'

const DEV_URL = process.env['ELECTRON_RENDERER_URL'] ?? 'http://localhost:5173'
const scrollbackStore = new ScrollbackStore(join(app.getPath('userData'), 'scrollback'))

let win: BrowserWindow | null = null
const config = new ConfigStore()
const ptyHost = new PtyHostBridge(() => win?.webContents ?? null)
const project = new ProjectManager(config, (s: ProjectState) => {
  if (win && !win.webContents.isDestroyed()) win.webContents.send('project:changed', s)
})
const discussionStore = new DiscussionStore()
const discussion = new DiscussionRunner({
  store: discussionStore,
  makeAdapter: () => new CliAdapter((pid) => project.effectiveEntries()[pid]),
  projectProfileIds: () => project.projectEntryIds(),
  projectRoot: () => config.get().currentProject,
  isTrusted: (root) => isTrusted(root, config.get().trust),
  emit: (id, ev) => {
    if (win && !win.webContents.isDestroyed()) win.webContents.send(discussionEventChannel(id), ev)
    if (ev.type === 'status' && ev.status === 'done') maybeNotify('Maestro — discussão concluída', discussionStore.get(id)?.topic ?? 'discussão')
  },
  now: () => Date.now(),
  ids: () => randomUUID(),
})
const queenStore = new QueenStore()
const mailbox = new Mailbox(undefined, undefined, 200, queenStore)
const agentTree = new AgentTree(undefined, queenStore)
const git = new GitService()
const files = new FileService()
const pins = new PinsStore()
const missions = new MissionStore()
const worktrees = new WorktreeService()
const emitPinsChanged = () => { if (win && !win.webContents.isDestroyed()) win.webContents.send('pins:changed') }
const emitMissionsChanged = () => { if (win && !win.webContents.isDestroyed()) win.webContents.send('missions:changed') }
const emitHandoffsChanged = () => { if (win && !win.webContents.isDestroyed()) win.webContents.send('handoffs:changed') }
// F4 (squad mode): estado vivo + entregas duráveis + wake event-driven + injeção de briefing.
const handoffs = new HandoffStore()
const wake = new WakeWriter({ write: (id, d) => ptyHost.write(id, d), isRunning: (id) => agentTree.get(id)?.status === 'running' })
const briefing = new BriefingInjector({ write: (id, d) => ptyHost.write(id, d) })
ptyHost.onData = (id) => briefing.noteData(id)
ptyHost.onExit = (id, code) => {
  const node = agentTree.get(id)
  const r = agentTree.markExited(id, code)
  if (r?.parentId) {
    mailbox.send({ from: 'system', to: r.parentId, text: `agent ${id} exited (code ${code})` })
    maybeNotify('Maestro — agente concluiu', `${node?.name ?? id} (code ${code})`)
  }
}
const bridge = new RendererBridge(() => win?.webContents ?? null)
// SquadRuntime depende do bridge (kill do worker) — construído após ele.
const squad = new SquadRuntime({ kill: async (id) => { try { await bridge.request('terminals.kill', { id }) } catch { /* pane já fechado */ } } })
let queen: QueenHandle | null = null
let mcpConfigPath: string | null = null
function queenInfo(): QueenInfo {
  return { running: queen != null, url: queen?.url ?? null, port: queen?.port ?? null, token: queen?.token ?? null, mcpConfigPath }
}

// OS notification gated centrally: respeita o toggle e só notifica em background.
function maybeNotify(title: string, body: string): void {
  if (!config.get().settings.taskNotify) return
  if (win?.isFocused()) return
  if (!Notification.isSupported()) return
  const n = new Notification({ title, body })
  n.on('click', () => { win?.show(); win?.focus() })
  n.show()
}

function setupAutoUpdate(): void {
  if (!app.isPackaged) return // dev não tem app-update.yml; só no app empacotado
  autoUpdater.on('error', (e) => console.error('[auto-update]', e))
  autoUpdater.on('update-downloaded', (info) => {
    new Notification({ title: 'Maestro', body: `Atualização ${info.version} baixada — será instalada ao fechar o app.` }).show()
  })
  void autoUpdater.checkForUpdatesAndNotify()
  setInterval(() => { void autoUpdater.checkForUpdates() }, 4 * 60 * 60 * 1000) // re-checa a cada 4h
}

function appIcon(): string {
  return app.isPackaged
    ? join(process.resourcesPath, 'icon.png')
    : join(__dirname, '../../build/icon.png')
}

function createWindow(): void {
  win = new BrowserWindow({
    width: 1400, height: 900, show: false, backgroundColor: '#0d1117', icon: appIcon(),
    webPreferences: {
      preload: join(__dirname, '../preload/index.cjs'),
      contextIsolation: true, nodeIntegration: false, sandbox: true, webSecurity: true,
    },
  })
  win.once('ready-to-show', () => win?.show())
  // Menu de contexto (botão direito): copiar/colar/selecionar tudo. Necessário em
  // terminais (Ctrl+V é literal ^V no shell) e como a menu bar nativa foi removida.
  win.webContents.on('context-menu', (_e, params) => {
    Menu.buildFromTemplate([
      { role: 'copy', enabled: params.editFlags.canCopy },
      { role: 'paste', enabled: params.editFlags.canPaste },
      { type: 'separator' },
      { role: 'selectAll' },
    ]).popup({ window: win ?? undefined })
  })
  if (process.env['ELECTRON_RENDERER_URL']) win.loadURL(DEV_URL)
  else win.loadFile(join(__dirname, '../renderer/index.html'))
}

function openProjectFromArgs(argv: string[], cwd: string): void {
  const p = projectPathFromArgs(userArgs(argv, app.isPackaged), cwd)
  if (p) { try { project.open(p) } catch { /* pasta inválida: ignora */ } }
}

// Instância única: `maestro <pasta>` numa segunda invocação foca a janela existente
// e abre a pasta, em vez de subir um segundo app.
const gotSingleInstanceLock = app.requestSingleInstanceLock()
if (!gotSingleInstanceLock) app.quit()
app.on('second-instance', (_e, argv, cwd) => {
  if (win) { if (win.isMinimized()) win.restore(); win.show(); win.focus() }
  openProjectFromArgs(argv, cwd)
})

app.whenReady().then(async () => {
  if (!gotSingleInstanceLock) return
  session.defaultSession.webRequest.onHeadersReceived((d, cb) =>
    cb({ responseHeaders: { ...d.responseHeaders,
      'Content-Security-Policy': ["default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self' ws://localhost:5173"],
    } }),
  )
  ptyHost.start()
  scrollbackStore.prune(config.get().panes.map((p) => p.id))
  queen = await startQueen({
    discussionRunner: discussion,
    discussionStore,
    effectiveEntries: () => project.effectiveEntries(),
    currentProject: () => config.get().currentProject,
    isTrusted: (root) => isTrusted(root, config.get().trust),
    mailbox,
    bridge,
    notify: (title, body) => { new Notification({ title, body }).show() },
    agentTree,
    pins,
    onPinsChanged: emitPinsChanged,
    missions,
    worktrees,
    onMissionsChanged: emitMissionsChanged,
    roleOf: (id) => agentTree.roleOf(id),
    hasTerminal: (id) => agentTree.get(id) !== undefined,
    // --- F4 ---
    handoffs,
    squad,
    wake,
    briefing,
    paneRole: (id) => agentTree.roleOf(id) ?? null,
    missionOf: (id) => {
      const root = config.get().currentProject
      if (!root) return null
      return missions.list(root).find((m) => m.paneIds.includes(id))?.id ?? null
    },
    resolveAgent: (name, missionId) => {
      const root = config.get().currentProject
      const entries = project.effectiveEntries()
      // roster da missão vence o catálogo
      if (missionId && root) {
        const m = missions.get(root, missionId)
        const rosterEntry = m?.roster?.find((r) => r.agent === name)
        if (rosterEntry && entries[rosterEntry.profileId]) {
          return { profileId: rosterEntry.profileId, agentName: name }
        }
      }
      // fallback catálogo: casa por id, senão por nome do agente
      if (entries[name]) return { profileId: name, agentName: entries[name].name ?? name }
      const byName = Object.entries(entries).find(([id, e]) => (e.name ?? id) === name)
      return byName ? { profileId: byName[0], agentName: byName[1].name ?? byName[0] } : null
    },
    onHandoffsChanged: emitHandoffsChanged,
  }, new QueenAuth(config.getOrCreateQueenToken()), { port: config.get().settings.queenPort })
  // publish url+token for agents/users (the panel references this file)
  try {
    const queenFile = join(app.getPath('userData'), 'queen.json')
    writeFileSync(queenFile, JSON.stringify({ url: queen.url, token: queen.token }, null, 2), { mode: 0o600 })
  } catch { /* non-fatal */ }
  // arquivo de config MCP (estático, usa ${VAR} expandido pelo CLI a partir do env do
  // painel) — painéis claude recebem --mcp-config <este arquivo> e já abrem conectados.
  try {
    const f = join(app.getPath('userData'), 'mcp-maestro.json')
    writeFileSync(f, JSON.stringify({ mcpServers: { maestro: { type: 'http', url: '${MAESTRO_MCP_URL}', headers: { Authorization: 'Bearer ${MAESTRO_MCP_TOKEN}' } } } }, null, 2))
    mcpConfigPath = f
  } catch { /* non-fatal */ }
  registerIpc({
    config, ptyHost, project, discussion, discussionStore, agentTree,
    isTrustedSender: makeSenderGuard(DEV_URL, app.isPackaged),
    scrollback: scrollbackStore,
    queenInfo,
    bridge,
    git,
    files,
    pins,
    emitPinsChanged,
    missions,
    worktrees,
    emitMissionsChanged,
    handoffs,
    wake,
    briefing,
    emitHandoffsChanged,
    currentProjectRoot: () => config.get().currentProject,
    suggestProfile: () => {
      const entries = project.effectiveEntries()
      const e = entries['claude'] ?? Object.values(entries).find((x) => x.discuss)
      if (!e?.discuss) return null
      // stdin quando o perfil declara stdin:true OU o template não tem {{prompt}}
      const stdin = e.discuss.stdin === true || !e.discuss.argsTemplate.includes('{{prompt}}')
      return { command: e.command, args: [...(e.args ?? []), ...e.discuss.argsTemplate], stdin }
    },
    notifyTask: maybeNotify,
    mcpAugment: (command, cwd, terminalId) =>
      applyMcp(command, cwd, queen ? { url: queen.url, token: queen.token } : null, mcpConfigPath, terminalId),
  })
  Menu.setApplicationMenu(null)
  createWindow()
  openProjectFromArgs(process.argv, process.cwd())
  setupAutoUpdate()
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow() })
})

app.on('before-quit', () => {
  squad.dispose(); briefing.dispose(); wake.dispose()
  ptyHost.dispose(); project.stop(); discussion.abortAll(); void queen?.close()
  try { rmSync(join(app.getPath('userData'), 'queen.json'), { force: true }) } catch { /* ignore */ }
  try { rmSync(join(app.getPath('userData'), 'mcp-maestro.json'), { force: true }) } catch { /* ignore */ }
})
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit() })
