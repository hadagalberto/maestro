import { app, BrowserWindow, Menu, session, Notification, net } from 'electron'
import { join, dirname, sep } from 'node:path'
import { homedir } from 'node:os'
import { pathToFileURL } from 'node:url'
import { writeFileSync, rmSync, readFileSync } from 'node:fs'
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
import { MemoryStore } from './memory/memoryStore'
import { MissionStore } from './missions/missionStore'
import { WorktreeService } from './git/worktreeService'
import { discussionEventChannel, type ProjectState } from '@shared/ipc'
import type { QueenInfo } from '@shared/queen'
import { randomUUID } from 'node:crypto'
import { readProjectArgs, userArgs } from './cliArgs'
import { augmentPaneMcp } from './mcp/inject'
import { SkillScanner } from './skills/scanner'
import { uninstallSkill } from './skills/installer'
import { ensureEnforcerFiles, resolveAllowedSkills, skillsAugment as computeSkillsAugment } from './skills/enforcer'
import { seedRoleSkills, ensureRoleSkill } from './skills/roleSeeder'
import { cliFromCommand } from './skills/cliAdapters'
import { CatalogStore } from './catalog/catalogStore'
import { MultiRegistry } from './catalog/multiRegistry'
import { effectiveRegistrySources, addRegistrySource, removeRegistrySource, toggleRegistrySource } from './catalog/registriesConfig'
import { fetchRegistryBytes, MAX_FILE_BYTES, MAX_INDEX_BYTES } from './catalog/registryFetch'
import { installCatalogItem, installedClisForCatalogItem, uninstallCatalogItem } from './catalog/installByType'
import type { SkillCli, SkillInfo, CatalogSearchResult, CatalogIndex, CatalogItemType } from '@shared/skills'
import type { RegistrySourceConfig } from '@shared/registries'
import { catalogIndexSchema } from '@shared/schemas'
import { TelemetryService } from './telemetry/telemetryService'
import { RecipesStore } from './recipes/recipesStore'
import { CronStore } from './cron/cronStore'
import { NodeCronDriver } from './cron/cronDriver'
import { CronService } from './cron/cronService'
import { MissionRunner } from './missions/missionRunner'
import { readInventory } from './catalog/inventory'
import type { InventoryKind } from '@shared/inventory'
import { detectClis } from './providers/detect'
import { KeyStore } from './providers/keyStore'
import { ProvidersStore } from './providers/providersStore'
import { testConnectivity } from './providers/testRemote'
import { MediaProvidersStore } from './media/mediaProvidersStore'
import { TokenUsageStore, type TokenUsageInput } from './history/tokenUsage'
import { ActivityLog, type ActivityInput } from './history/activityLog'
import type { TokenUsageFilter, ActivityFilter } from '@shared/history'
import { StatusService } from './status/statusService'

const DEV_URL = app.isPackaged ? undefined : process.env['ELECTRON_RENDERER_URL']
const RENDERER_FILE = join(__dirname, '../renderer/index.html')
const scrollbackStore = new ScrollbackStore(join(app.getPath('userData'), 'scrollback'))

let win: BrowserWindow | null = null
// Guard único de envio ao renderer. Precisa checar a JANELA além do webContents: no
// before-quit (checkpoint de histórico) a BrowserWindow já pode ter sido destruída, e aí
// só tocar em `win.webContents` lança "Object has been destroyed" — era o erro exibido no
// diálogo de crash ao fechar o app. Função (hoisted) para poder ser usada nos callbacks
// declarados acima da sua posição.
function send(channel: string, ...args: unknown[]): void {
  if (win === null || win.isDestroyed() || win.webContents.isDestroyed()) return
  win.webContents.send(channel, ...args)
}
// F8 — StatusService (cockpit de orquestração): declarado cedo (molde `queen`/`enforcerPaths`
// abaixo) porque emitMissionsChanged/emitHandoffsChanged/emitHistoryChanged (definidos logo
// adiante) precisam chamar statusService.markDirty() — construído de fato só depois de
// missions/handoffs/agentTree existirem (ver mais abaixo, perto de `const handoffs`).
let statusService: StatusService | null = null
const config = new ConfigStore()
const ptyHost = new PtyHostBridge(() => win?.webContents ?? null)
const project = new ProjectManager(config, (s: ProjectState) => {
  send('project:changed', s)
})
const discussionStore = new DiscussionStore()
const discussion = new DiscussionRunner({
  store: discussionStore,
  makeAdapter: () => {
    const entries = project.effectiveEntries()
    return new CliAdapter((pid) => Object.hasOwn(entries, pid) ? entries[pid] : undefined)
  },
  projectProfileIds: () => project.projectEntryIds(),
  projectRoot: () => config.get().currentProject,
  isTrusted: (root) => isTrusted(root, config.get().trust),
  emit: (id, ev) => {
    send(discussionEventChannel(id), ev)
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
const memory = new MemoryStore()
const missions = new MissionStore()
const worktrees = new WorktreeService()
const emitPinsChanged = () => { send('pins:changed') }
const emitMemoryChanged = () => { send('memory:changed') }
// F8 — StatusService assina estas 3 fontes (missions/handoffs/activity) para recomputar:
// markDirty() aqui, não um subscriber separado — mesmo evento, dois efeitos (push local +
// push do status agregado).
const emitMissionsChanged = () => { send('missions:changed'); statusService?.markDirty() }
const emitHandoffsChanged = () => { send('handoffs:changed'); statusService?.markDirty() }
const emitSkillsChanged = () => { send('skills:changed') }
const emitRecipesChanged = () => { send('recipes:changed') }
const emitCronChanged = () => { send('cron:changed') }
const emitHistoryChanged = () => { send('history:changed'); statusService?.markDirty() }

// HISTÓRICO — persistência de custo/tokens + log de atividade (JSONL append-only em
// userData/history, ver history/jsonlStore.ts para a decisão de formato/dep).
const tokenUsageStore = new TokenUsageStore(join(app.getPath('userData'), 'history', 'token-usage.jsonl'))
const activityLog = new ActivityLog(join(app.getPath('userData'), 'history', 'activity-log.jsonl'))
const history = {
  tokenUsage: (f: TokenUsageFilter) => ({ rows: tokenUsageStore.list(f), summary: tokenUsageStore.summary(f) }),
  activity: (f: ActivityFilter) => activityLog.list(f),
  recordTokenUsage: (input: TokenUsageInput) => { tokenUsageStore.append(input); emitHistoryChanged() },
  logActivity: (input: ActivityInput) => { activityLog.append(input); emitHistoryChanged() },
}
// missionId do pane no projeto ATUAL — mesma lógica do QueenToolDeps.missionOf (tools.ts),
// reusada aqui pois ptyHost.onExit não tem acesso aos deps do MCP.
function missionIdForPane(id: string): string | null {
  const root = config.get().currentProject
  if (!root) return null
  return missions.list(root).find((m) => m.paneIds.includes(id))?.id ?? null
}

// F7 — telemetria de custo/tokens por pane (poll único de 2s; feature-flag settings.telemetry).
const telemetry = new TelemetryService({
  // `?? true`: configs já gravados não passam por migrate() e não têm a chave (ver §4.13)
  enabled: () => config.get().settings.telemetry ?? true,
  emit: (snap) => { send('telemetry:changed', snap) },
})

// F5 — skills instaladas + catálogo (marketplace OSS).
const skillScanner = new SkillScanner({ home: homedir(), projectRoot: () => config.get().currentProject })
const catalogStore = new CatalogStore()
// core (marketplace unificado) — index bundled em resources/registry (empacotado via
// electron-builder.yml extraResources, FORA do asar). Dev: resolve relativo à raiz do
// projeto (app.getAppPath() aponta pra lá antes do build); empacotado: process.resourcesPath.
function registryResourcesDir(): string {
  return app.isPackaged ? join(process.resourcesPath, 'registry') : join(app.getAppPath(), 'resources', 'registry')
}
function loadBundledRegistryIndex(): CatalogIndex | null {
  try {
    const raw = readFileSync(join(registryResourcesDir(), 'index.json'), 'utf8')
    const parsed = catalogIndexSchema.safeParse(JSON.parse(raw))
    return parsed.success ? parsed.data : null
  } catch {
    return null
  }
}
// defesa em profundidade: `rel` é montado a partir de item.dir (não sanitizado como os
// nomes de arquivo em `files[]`) — garante que a leitura nunca escapa de registryResourcesDir.
function readBundledRegistryFile(rel: string): Buffer | null {
  const root = registryResourcesDir()
  const abs = join(root, rel)
  const normalizedRoot = root.endsWith(sep) ? root : root + sep
  if (abs !== root && !abs.startsWith(normalizedRoot)) return null
  try { return readFileSync(abs) } catch { return null }
}
// F8 (App schema+multi) — fetch com suporte a `file://` (além de http/https via net.fetch):
// permite uma fonte apontar direto pro index.json de um checkout local do maestro-registry
// sem precisar de um servidor HTTP — ver docs no topo de registriesConfig.ts sobre o formato
// de URL esperado (`file:///C:/caminho/sem/barra/final`).
async function fetchTextMulti(url: string, localBase?: string): Promise<string> {
  return (await fetchRegistryBytes(url, MAX_INDEX_BYTES, net.fetch, localBase)).toString('utf8')
}
async function fetchBinMulti(url: string, localBase?: string): Promise<Buffer> {
  return fetchRegistryBytes(url, MAX_FILE_BYTES, net.fetch, localBase)
}
// F8 — substitui o RegistryClient único por um MultiRegistry: uma instância de
// RegistryClient por fonte HABILITADA em settings.registries (ou o fallback singular
// registryUrl/DEFAULT_REGISTRY_URL quando ausente — ver effectiveRegistrySources).
// catalogSearch/installFromRegistry/catalog.refresh abaixo consultam isto, não mais um
// RegistryClient direto.
const multiRegistry = new MultiRegistry(
  () => effectiveRegistrySources(config.get().settings),
  {
    fetchText: fetchTextMulti,
    fetchBin: fetchBinMulti,
    now: () => Date.now(),
    cache: catalogStore,
    loadBundled: loadBundledRegistryIndex,
    readBundledFile: readBundledRegistryFile,
  },
)

// --- F8: CRUD das fontes do catálogo (aba Fontes do MarketplacePanel) ---
function registriesList(): RegistrySourceConfig[] {
  return effectiveRegistrySources(config.get().settings)
}
function registriesAdd(name: string, url: string): { ok: boolean; message?: string; registries: RegistrySourceConfig[] } {
  try {
    const next = addRegistrySource(effectiveRegistrySources(config.get().settings), { name, url })
    config.set({ settings: { registries: next } })
    return { ok: true, registries: next }
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : String(e), registries: effectiveRegistrySources(config.get().settings) }
  }
}
function registriesRemove(id: string): RegistrySourceConfig[] {
  const next = removeRegistrySource(effectiveRegistrySources(config.get().settings), id)
  config.set({ settings: { registries: next } })
  return next
}
function registriesToggle(id: string, enabled: boolean): RegistrySourceConfig[] {
  const next = toggleRegistrySource(effectiveRegistrySources(config.get().settings), id, enabled)
  config.set({ settings: { registries: next } })
  return next
}

// F5 §4.13 — allowedSkills da missão (F2/F4): campo aditivo, ainda sem UI que o escreva;
// null = sem restrição (universo), mesma semântica de ausência em resolveAllowedSkills.
function missionAllowedSkills(paneId: string): string[] | null {
  const root = config.get().currentProject
  if (!root) return null
  const m = missions.list(root).find((mm) => mm.paneIds.includes(paneId))
  return m?.allowedSkills ?? null
}

// pty:create §4.12/4.13 — resolve role/skills do agente (profileId) + allowedSkills da
// missão do pane, garante a role skill instalada no CLI alvo, e devolve args/env do
// enforcement mecânico (só claude; demais CLIs são deploy-only, ver skillsAugment).
// Pure-orch: role orchestrator sempre leva MAESTRO_ROLE + hook (bloqueia Bash/Edit/Write).
// `paneRole` (pty:create a.role) vence o role do profile — identidade do pane no spawn.
function skillsAugmentImpl(
  command: string,
  profileId: string | undefined,
  paneId: string,
  paneRole?: import('@shared/types').AgentRole,
): { args: string[]; env: Record<string, string> } {
  if (!enforcerPaths) return { args: [], env: {} }
  const entry = profileId ? project.effectiveEntries()[profileId] : undefined
  const cli = cliFromCommand(command)
  const role = paneRole ?? entry?.role
  const roleSkillId = role && cli ? ensureRoleSkill(role, cli, homedir()) : null
  const allowed = resolveAllowedSkills(entry?.skills, missionAllowedSkills(paneId), roleSkillId)
  return computeSkillsAugment(command, allowed, enforcerPaths, role)
}

// Gap pré-existente ratificado no parecer da fase Painel (desvio 2): scanned vem de
// skillScanner.scan(), que só vê diretórios com SKILL.md — agents/*.md e hooks em
// settings.json não são detectados. Efeito: para type agent/hook o botão do Marketplace
// sempre mostra "instalar" (nunca "reinstalar"), mesmo já instalado. Backlog: estender o
// scan em src/main/skills/scanner.ts.
function installedClisFor(scanned: SkillInfo[], id: string): SkillCli[] {
  const found = scanned.find((s) => s.id.toLowerCase() === id.toLowerCase())
  return found ? [...new Set(found.presences.map((p) => p.cli))] : []
}

async function catalogSearch(query: string, cli?: SkillCli): Promise<{ items: CatalogSearchResult[]; stale: boolean }> {
  const { index, stale } = await multiRegistry.index()
  const q = query.trim().toLowerCase()
  const scanned = skillScanner.scan()
  const items = index.items
    .filter((it) => {
      if (cli && !it.clis.includes(cli)) return false
      if (!q) return true
      return it.id.toLowerCase().includes(q) || it.name.toLowerCase().includes(q) ||
        it.description.toLowerCase().includes(q) || it.tags.some((t) => t.toLowerCase().includes(q))
    })
    .map((it) => ({
      ...it,
      // skill → scanner (SKILL.md); agent/hook → checagem por tipo (arquivo com marker / _maestroId no settings.json)
      installed: (it.type ?? 'skill') === 'skill'
        ? installedClisFor(scanned, it.id)
        : installedClisForCatalogItem(it, homedir(), recipes),
    }))
  return { items, stale }
}

// Núcleo do install — usado tanto pela tool MCP (propaga throw; o SDK devolve isError) quanto
// pelo IPC (catalogInstall abaixo, que envolve em {ok,message,skills} pro painel). Emite
// skills:changed aqui (não no handler IPC) para que o install via MCP também atualize o
// painel sem reiniciar — o fluxo §5 "agente instala via MCP" exige isso mesmo sem passar
// pelo chokepoint do ipcRouter.
async function installFromRegistry(id: string, cli: SkillCli): Promise<{ path: string }> {
  const { index } = await multiRegistry.index()
  const item = index.items.find((it) => it.id === id)
  if (!item) throw new Error(`item "${id}" não encontrado no catálogo`)
  const files = await multiRegistry.fetchItemFiles(item)
  const r = installCatalogItem({ item, files, cli, home: homedir(), recipes })
  catalogStore.pushInstall(item.id, cli)
  emitSkillsChanged()
  return r
}

async function mcpCatalogSearch(query: string, cli?: SkillCli): Promise<CatalogSearchResult[]> {
  return (await catalogSearch(query, cli)).items
}

async function catalogInstall(id: string, cli: SkillCli): Promise<{ ok: boolean; message?: string; skills: SkillInfo[] }> {
  try {
    await installFromRegistry(id, cli)
    return { ok: true, skills: skillScanner.scan() }
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : String(e), skills: skillScanner.scan() }
  }
}

// Packs §item 2 — uninstall de agent/hook pela UI (skill continua por skillsUninstall/
// scanner, que já resolve o path real via presence user+managed). type vem do item do
// catálogo selecionado no painel (SkillsPanel só sabe disso pelo catalog:search).
function catalogUninstall(id: string, type: CatalogItemType, cli: SkillCli): { ok: boolean; message?: string } {
  try {
    uninstallCatalogItem({ type, id, cli, home: homedir(), recipes })
    return { ok: true }
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : String(e) }
  }
}

function skillsUninstall(id: string, cli: SkillCli): SkillInfo[] {
  const scanned = skillScanner.scan()
  const info = scanned.find((s) => s.id.toLowerCase() === id.toLowerCase())
  const presence = info?.presences.find((p) => p.cli === cli && p.scope === 'user' && p.managedByMaestro)
  if (!presence) throw new Error('skill não gerenciada pelo Maestro ou fora do escopo user — remova manualmente')
  uninstallSkill(dirname(presence.path))
  return skillScanner.scan()
}
// F4 (squad mode): estado vivo + entregas duráveis + wake event-driven + injeção de briefing.
const handoffs = new HandoffStore()
const wake = new WakeWriter({ write: (id, d) => ptyHost.write(id, d), isRunning: (id) => agentTree.get(id)?.status === 'running' })
const briefing = new BriefingInjector({ write: (id, d) => ptyHost.write(id, d) })
// F8 — StatusService: agrega missions/handoffs/telemetria/tasks + currentStep heurístico
// (tap de PTY) num snapshot único por missão/pane (ver status/statusService.ts). Construído
// aqui (não antes) porque depende de missions/handoffs/agentTree/telemetry, todos já vivos.
statusService = new StatusService({
  currentProject: () => config.get().currentProject,
  missions,
  handoffs,
  agentTree,
  telemetry: { snapshot: () => telemetry.snapshot() },
  emit: (snap) => { send('status:changed', snap) },
})
// F7 §4.11: tap de output já existia (F4, alimenta o BriefingInjector) — telemetry.paneOutput
// e statusService.noteOutput (F8, currentStep heurístico) penduram no MESMO tap em vez de um
// handler próprio no PtyHostBridge (só há 1 slot onData).
ptyHost.onData = (id, data) => {
  briefing.noteData(id)
  // Wake só entrega no orquestrador após silêncio no PTY dele (evita engolir handoff
  // no meio de "Brewed… / thinking" e deixar a missão parada).
  wake.noteData(id)
  // Worker com output cancela idle "preso no welcome".
  squad.noteOutput(id)
  telemetry.paneOutput(id, Buffer.byteLength(data, 'utf8'))
  statusService?.noteOutput(id, data)
}
ptyHost.onExit = (id, code) => {
  queenAuth?.revokePaneToken(id)
  const node = agentTree.get(id)
  // HISTÓRICO: captura ANTES de markExited apagar o node do AgentTree caso `close` já
  // tenha sido chamado por outro caminho — missionId/node.name precisam estar vivos aqui.
  const missionId = missionIdForPane(id)
  // Antes de limpar a árvore: se era worker sem handoff, acorda o orquestrador.
  squad.notifyExit(id)
  const r = agentTree.markExited(id, code)
  if (r?.parentId) {
    mailbox.send({ from: 'system', to: r.parentId, text: `agent ${id} exited (code ${code})` })
    maybeNotify('Maestro — agente concluiu', `${node?.name ?? id} (code ${code})`)
  }
  // pane que morreu congela o valor até o pty:kill correspondente (auto-restart reabre
  // via paneOpened idempotente); ver TelemetryService.paneClosed/paneOpened.
  telemetry.paneClosed(id)
  // F8 — exit muda lifecycle (done/error) imediatamente; não espera o próximo onData ruidoso
  // nem uma mudança não-relacionada em missions/handoffs para refletir no cockpit.
  statusService?.markDirty()
  // HISTÓRICO §4.2 — ponto de ciclo de vida "exit/erro de pane". Nunca grava TokenUsage
  // aqui (ver comentário em tokenUsage.ts) — só o log de atividade.
  history.logActivity({
    category: 'pane', level: code === 0 ? 'info' : 'warn', missionId, paneId: id,
    message: `pane "${node?.name ?? id}" encerrado (code ${code})`,
  })
}
const bridge = new RendererBridge(() => win?.webContents ?? null)
// SquadRuntime depende do bridge (kill) + wake (anti-travamento: worker mudo / exit sem handoff).
const squad = new SquadRuntime({
  kill: async (id) => { try { await bridge.request('terminals.kill', { id }) } catch { /* pane já fechado */ } },
  onStall: (inv, reason) => {
    const msg =
      reason === 'no-output'
        ? `[maestro] Subagente "${inv.agentName}" (${inv.workerId.slice(0, 8)}) sem atividade após spawn — pode estar preso no welcome/paste. Re-despache com agent_invoke se o build não avançar.`
        : reason === 'exit-without-handoff'
          ? `[maestro] Subagente "${inv.agentName}" SAIU sem handoff_submit. Trate como falha/parcial: handoff_list, re-despache ou continue sem essa entrega.`
          : `[maestro] Subagente "${inv.agentName}" sem handoff há tempo demais. Verifique o pane ou re-despache — não fique brewing sem progresso.`
    wake.wake(inv.orchestratorId, msg)
    // Nudge no próprio worker se ainda running e só “mudo” (paste pendente)
    if (reason === 'no-output' && agentTree.get(inv.workerId)?.status === 'running') {
      ptyHost.write(inv.workerId, '\r')
      setTimeout(() => {
        if (agentTree.get(inv.workerId)?.status === 'running') {
          ptyHost.write(
            inv.workerId,
            `\x1b[200~Execute o briefing AGORA (arquivo em .maestro/briefings se houver). Ao terminar: handoff_submit. Não espere o humano.\x1b[201~\r`,
          )
        }
      }, 300)
    }
    history.logActivity({
      category: 'agent', level: 'warn', missionId: inv.missionId, paneId: inv.workerId,
      message: `stall ${reason}: ${inv.agentName}`,
    })
  },
})
// F8 — receitas + cron. MissionRunner depende do bridge/briefing (spawn+injeção de
// briefing sem intervenção do renderer) — construído após ambos.
const recipes = new RecipesStore()
const cronStore = new CronStore()
// F9 — Providers: CRUD de metadados remotos (config) + key cifrada (safeStorage, arquivo
// próprio — nunca junto do maestro.json).
const providerKeys = new KeyStore()
const providersStore = new ProvidersStore(config, providerKeys)
// Mídia — geração de imagem/vídeo/voz (tools MCP). Reusa o mesmo KeyStore/cofre acima
// (namespace "media:<id>" — ver mediaProvidersStore.ts) — key nunca sai do main.
const mediaProviders = new MediaProvidersStore(config, providerKeys)
const missionRunner = new MissionRunner({
  missions,
  worktrees,
  currentProject: () => config.get().currentProject,
  effectiveEntries: () => project.effectiveEntries(),
  bridge,
  briefing,
  defaultProfile: async () => (await project.state()).defaultProfile,
})
const cronService = new CronService({
  store: cronStore,
  driver: new NodeCronDriver(),
  recipes,
  startMission: (input) => missionRunner.start(input),
  missionStatus: (root, id) => missions.get(root, id)?.status ?? null,
  currentProject: () => config.get().currentProject,
  isTrusted: (root) => isTrusted(root, config.get().trust),
  // SEMPRE mostra (não usa o gate de foco/toggle do maybeNotify — falha de automação
  // precisa ser visível mesmo com a janela em foco ou notificações de tarefa desligadas).
  notifyFailure: (title, body) => { new Notification({ title, body }).show() },
  onChanged: emitCronChanged,
})
let queen: QueenHandle | null = null
let queenAuth: QueenAuth | null = null
let mcpConfigPath: string | null = null
let enforcerPaths: { settingsPath: string; hookPath: string } | null = null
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
  win.webContents.on('will-navigate', (event) => event.preventDefault())
  win.webContents.on('will-redirect', (event) => event.preventDefault())
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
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
  if (DEV_URL) void win.loadURL(DEV_URL)
  else void win.loadFile(RENDERER_FILE)
}

async function openLaunchProject(path: string | null): Promise<boolean> {
  if (!path) return true
  try {
    await project.open(path, { announce: true })
    return true
  } catch (error) {
    console.error(`maestro: ${error instanceof Error ? error.message : 'Falha ao abrir a pasta do projeto.'}`)
    return false
  }
}

// Instância única: `maestro <pasta>` numa segunda invocação foca a janela existente
// e abre a pasta, em vez de subir um segundo app.
const launchProject = readProjectArgs(userArgs(process.argv, app.isPackaged), process.cwd())
const gotSingleInstanceLock = 'path' in launchProject && app.requestSingleInstanceLock()
if ('error' in launchProject) {
  console.error(`maestro: ${launchProject.error}`)
  app.exit(1)
} else if (!gotSingleInstanceLock) app.quit()
app.on('second-instance', (_e, argv, cwd) => {
  const requested = readProjectArgs(userArgs(argv, app.isPackaged), cwd)
  if ('error' in requested) {
    console.error(`maestro: ${requested.error}`)
    return
  }
  if (win) { if (win.isMinimized()) win.restore(); win.show(); win.focus() }
  void openLaunchProject(requested.path)
})

app.whenReady().then(async () => {
  if (!gotSingleInstanceLock || 'error' in launchProject) return
  if (!await openLaunchProject(launchProject.path)) { app.exit(1); return }
  // Em dev (renderer servido pelo vite), o header CSP bloquearia o preâmbulo inline
  // do react-refresh ("can't detect preamble") — o meta CSP do index.html continua valendo.
  if (!DEV_URL) {
    session.defaultSession.webRequest.onHeadersReceived((d, cb) =>
      cb({ responseHeaders: { ...d.responseHeaders,
        'Content-Security-Policy': ["default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:"],
      } }),
    )
  }
  ptyHost.start()
  scrollbackStore.prune(config.get().panes.map((p) => p.id))
  // F5 §4.13 — enforcement mecânico (hook do claude) + seed das 4 role skills (re-seed
  // estilo "Originals", idempotente): ambos precisam rodar antes do 1º spawn de pane.
  enforcerPaths = ensureEnforcerFiles(app.getPath('userData'))
  seedRoleSkills(homedir())
  const auth = new QueenAuth(config.getOrCreateQueenToken())
  queenAuth = auth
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
    memory,
    onMemoryChanged: emitMemoryChanged,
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
    // --- F5 ---
    catalog: { search: mcpCatalogSearch, install: installFromRegistry },
    // --- F8 ---
    recipes,
    cron: cronService,
    onRecipesChanged: emitRecipesChanged,
    onCronChanged: emitCronChanged,
    // --- F9 (Config Geral) --- '' (campo limpo no Settings) = sem default, mesma
    // convenção do registryUrl (linha acima: `|| DEFAULT_REGISTRY_URL`).
    defaultModel: () => config.get().settings.orchestratorModel || undefined,
    // --- F8 (Harness automático) — ausente/{} = agent_invoke idêntico ao comportamento atual.
    autoHarness: () => ({
      enabled: config.get().settings.autoHarness?.enabled === true,
      modelTiers: config.get().settings.modelTiers,
      override: config.get().settings.harnessOverride,
    }),
    // --- Mídia ---
    media: {
      list: () => mediaProviders.list(),
      isReady: (id) => mediaProviders.isReady(id),
      reveal: (id) => mediaProviders.reveal(id),
      defaultFor: (modality) => mediaProviders.defaultFor(modality),
    },
    // --- HISTÓRICO ---
    history: { logActivity: history.logActivity },
  }, auth, { port: config.get().settings.queenPort })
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
    isTrustedSender: makeSenderGuard(DEV_URL ?? pathToFileURL(RENDERER_FILE).href,
      () => win && !win.isDestroyed() ? win.webContents.id : undefined),
    scrollback: scrollbackStore,
    queenInfo,
    bridge,
    git,
    files,
    pins,
    emitPinsChanged,
    memory,
    emitMemoryChanged,
    missions,
    worktrees,
    emitMissionsChanged,
    handoffs,
    wake,
    briefing,
    emitHandoffsChanged,
    currentProjectRoot: () => config.get().currentProject,
    suggestProfile: () => project.suggestProfile(),
    notifyTask: maybeNotify,
    mcpAugment: (command, cwd, terminalId) =>
      augmentPaneMcp(command, cwd, queen?.url, auth, mcpConfigPath, terminalId),
    revokePaneToken: (id) => auth.revokePaneToken(id),
    // --- F5 ---
    skills: { scan: () => skillScanner.scan(), uninstall: skillsUninstall },
    catalog: {
      search: catalogSearch,
      install: catalogInstall,
      refresh: async () => {
        try { const r = await multiRegistry.index(true); return { ok: true, stale: r.stale } }
        catch { return { ok: false, stale: true } }
      },
      uninstall: catalogUninstall,
    },
    // --- F8 (App schema+multi): fontes do catálogo (aba Fontes do MarketplacePanel) ---
    registries: {
      list: registriesList,
      add: registriesAdd,
      remove: registriesRemove,
      toggle: registriesToggle,
    },
    skillsAugment: skillsAugmentImpl,
    emitSkillsChanged,
    // --- F7 ---
    telemetry: {
      paneOpened: (p) => telemetry.paneOpened(p),
      paneClosed: (id) => telemetry.paneClosed(id),
      paneRemoved: (id) => telemetry.paneRemoved(id),
      get: () => telemetry.snapshot(),
    },
    // --- F8 ---
    recipes,
    cron: cronService,
    emitRecipesChanged,
    emitCronChanged,
    // --- Catálogos READ-ONLY (MCPs/Hooks/Rules/Tools/Plugins por CLI) ---
    inventory: (kind: InventoryKind) => readInventory(kind, { home: homedir(), projectRoot: () => config.get().currentProject }),
    // --- F9 (Providers) ---
    providers: {
      detectClis,
      listRemote: () => providersStore.list(),
      addRemote: (input) => providersStore.add(input),
      removeRemote: (id) => providersStore.remove(id),
      setKey: (id, key) => providersStore.setKey(id, key),
      clearKey: (id) => providersStore.clearKey(id),
      // Teste de conectividade real (decisão do consultor F9): testPresence() é a
      // pré-condição (baseUrl + key configuradas); só então chamamos o endpoint de fato.
      // Nunca disparado automaticamente — só no clique do botão "testar" no painel.
      testRemote: async (id: string) => {
        const pres = providersStore.testPresence(id)
        if (!pres.ok) return pres
        const p = providersStore.get(id)!
        return testConnectivity(p, providerKeys.reveal(id)!, fetch)
      },
    },
    // --- Mídia ---
    media: {
      list: () => mediaProviders.list(),
      setEnabled: (id, enabled) => mediaProviders.setEnabled(id, enabled),
      setKey: (id, key) => mediaProviders.setKey(id, key),
      clearKey: (id) => mediaProviders.clearKey(id),
    },
    // --- HISTÓRICO ---
    history,
    // --- F8 (StatusService) ---
    status: {
      get: () => statusService?.snapshot() ?? { missions: [], orphanPanes: [] },
      paneOpened: (id) => statusService?.paneOpened(id),
      paneRemoved: (id) => statusService?.paneRemoved(id),
    },
  })
  Menu.setApplicationMenu(null)
  createWindow()
  setupAutoUpdate()
  telemetry.start()
  cronService.start() // reagenda jobs persistidos (jobs perdidos com o app fechado não disparam retroativamente)
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow() })
})

app.on('before-quit', () => {
  // HISTÓRICO §checkpoint de fechamento — panes que continuam abertos entre sessões do app
  // (nunca passam por pty:kill) perderiam o acumulado ao fechar; grava um checkpoint com o
  // total corrente de cada um. Sem risco de dobrar: a próxima sessão do app cria um
  // TelemetryService NOVO (acumulador zerado) — a linha final de cada pane (gravada no seu
  // eventual pty:kill futuro) soma só o que acumulou DEPOIS deste checkpoint.
  for (const [id, t] of Object.entries(telemetry.snapshot())) {
    if (t.tokensIn === 0 && t.tokensOut === 0 && t.cacheRead === 0 && t.cacheWrite === 0) continue
    history.recordTokenUsage({
      paneId: id,
      model: t.model,
      missionId: missionIdForPane(id),
      agentName: agentTree.get(id)?.name,
      inputTokens: t.tokensIn,
      outputTokens: t.tokensOut,
      cacheReadTokens: t.cacheRead,
      cacheWriteTokens: t.cacheWrite,
      costUsd: t.costUsd,
    })
  }
  squad.dispose(); briefing.dispose(); wake.dispose(); telemetry.stop(); cronService.stop(); statusService?.dispose()
  ptyHost.dispose(); project.stop(); discussion.abortAll(); void queen?.close()
  try { rmSync(join(app.getPath('userData'), 'queen.json'), { force: true }) } catch { /* ignore */ }
  try { rmSync(join(app.getPath('userData'), 'mcp-maestro.json'), { force: true }) } catch { /* ignore */ }
})
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit() })
