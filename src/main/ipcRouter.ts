import { existsSync } from 'node:fs'
import { dirname } from 'node:path'
import { randomUUID } from 'node:crypto'
import { ipcMain, shell, dialog, type IpcMainInvokeEvent } from 'electron'
import { schemaByChannel } from '@shared/schemas'
import { TRUST_REQUIRED, type IpcChannel, type IpcRequest, type ProjectState } from '@shared/ipc'
import type { MissionView } from '@shared/missions'
import type { QueenInfo, QueenResponse } from '@shared/queen'
import { ConfigStore } from './configStore'
import { PtyHostBridge } from './ptyHostBridge'
import { ProjectDirectoryError, type ProjectManager } from './projectManager'
import { scaffoldMaestroConfig } from './maestroConfig'
import { isTrusted, canonical } from './trust'
import { DiscussionRunner } from './discussion/discussionRunner'
import { DiscussionStore } from './discussion/discussionStore'
import type { AgentTree } from './queen/agentTree'
import type { GitService } from './git/gitService'
import type { FileService } from './files/fileService'
import type { PinsStore } from './pins/pinsStore'
import type { MemoryStore } from './memory/memoryStore'
import type { MissionStore } from './missions/missionStore'
import type { WorktreeService } from './git/worktreeService'
import type { HandoffStore } from './queen/handoffStore'
import type { WakeWriter } from './queen/wake'
import type { BriefingInjector } from './queen/briefing'
import type { SkillInfo, SkillCli, CatalogSearchResult, CatalogItemType } from '@shared/skills'
import type { RegistrySourceConfig } from '@shared/registries'
import type { TelemetrySnapshot } from '@shared/telemetry'
import type { RecipesStore } from './recipes/recipesStore'
import type { CronService } from './cron/cronService'
import type { InventoryKind, InventoryItem } from '@shared/inventory'
import type { CliDetection, RemoteProviderView, RemoteProviderInput } from '@shared/providers'
import type { MediaProviderId, MediaProviderView } from '@shared/media'
import type { TokenUsageFilter, TokenUsageQueryResult, ActivityFilter, ActivityRow } from '@shared/history'
import type { TokenUsageInput } from './history/tokenUsage'
import type { ActivityInput } from './history/activityLog'
import type { StatusSnapshot } from '@shared/status'

export interface RouterDeps {
  config: ConfigStore
  ptyHost: PtyHostBridge
  project: ProjectManager
  discussion: DiscussionRunner
  discussionStore: DiscussionStore
  agentTree: AgentTree
  isTrustedSender: (e: Electron.IpcMainInvokeEvent | Electron.IpcMainEvent) => boolean
  scrollback: { save: (id: string, data: string) => void; load: (id: string) => string | null; delete?: (id: string) => void }
  queenInfo: () => QueenInfo
  bridge: { handleResponse: (r: QueenResponse) => void }
  git: GitService
  files: FileService
  pins: PinsStore
  emitPinsChanged: () => void
  // --- F6 (memória compartilhada) ---
  memory: MemoryStore
  emitMemoryChanged: () => void
  missions: MissionStore
  worktrees: WorktreeService
  emitMissionsChanged: () => void
  // --- F4 ---
  handoffs: HandoffStore
  wake: Pick<WakeWriter, 'wake'>
  briefing: Pick<BriefingInjector, 'inject'>
  emitHandoffsChanged: () => void
  currentProjectRoot: () => string | null
  suggestProfile: () => { command: string; args: string[]; stdin?: boolean } | null   // AI cmd+args for commit suggestion
  notifyTask: (title: string, body: string) => void                  // OS notification (gated in main)
  // terminalId: repassado a applyMcp p/ anexar ?tid= nas URLs de codex/opencode (F3 §4.9/4.10)
  mcpAugment: (command: string, cwd: string, terminalId: string) => { args: string[]; env: Record<string, string> }
  revokePaneToken: (id: string) => void
  // --- F5 (skills + catálogo) ---
  skills: { scan: () => SkillInfo[]; uninstall: (id: string, cli: SkillCli) => SkillInfo[] }
  catalog: {
    search: (q: string, cli?: SkillCli) => Promise<{ items: CatalogSearchResult[]; stale: boolean }>
    install: (id: string, cli: SkillCli) => Promise<{ ok: boolean; message?: string; skills: SkillInfo[] }>
    refresh: () => Promise<{ ok: boolean; stale: boolean }>
    // Packs — uninstall de agent/hook (skill continua via skills.uninstall/scanner acima).
    uninstall: (id: string, type: CatalogItemType, cli: SkillCli) => { ok: boolean; message?: string }
  }
  // profileId (F5 §4.2): resolve role/skills do agente no main para o enforcement mecânico;
  // paneId = a.id do pty:create (allowedSkills de missão, F2/F4).
  // role do pane (a.role) — pure-orch: orchestrator sempre leva hook even sem allowlist
  skillsAugment: (command: string, profileId: string | undefined, paneId: string, role?: import('@shared/types').AgentRole) => { args: string[]; env: Record<string, string> }
  emitSkillsChanged: () => void
  // --- F7 (telemetria de custo/tokens) ---
  // paneClosed = processo saiu (onExit, pode reabrir via auto-restart); paneRemoved =
  // usuário tirou o pane do grid (pty:kill) — eventos semanticamente distintos (§4.14).
  telemetry: { paneOpened: (p: { id: string; command: string; cwd: string }) => void; paneClosed: (id: string) => void; paneRemoved: (id: string) => void; get: () => TelemetrySnapshot }
  // --- F8 (receitas + cron) ---
  recipes: RecipesStore
  cron: CronService
  emitRecipesChanged: () => void
  emitCronChanged: () => void
  // --- Catálogos READ-ONLY (MCPs/Hooks/Rules/Tools/Plugins por CLI) ---
  inventory: (kind: InventoryKind) => InventoryItem[]
  // --- F8 (App schema+multi): fontes do catálogo (MultiRegistry) — aba Fontes do
  // MarketplacePanel. add devolve {ok,message} (erro esperado — url ruim, dedup, etc.);
  // remove/toggle LANÇAM no erro (ex.: "mantenha ao menos 1 fonte habilitada"), propagado
  // como rejeição da Promise pro renderer (mesmo molde de mission:gate).
  registries: {
    list: () => RegistrySourceConfig[]
    add: (name: string, url: string) => { ok: boolean; message?: string; registries: RegistrySourceConfig[] }
    remove: (id: string) => RegistrySourceConfig[]
    toggle: (id: string, enabled: boolean) => RegistrySourceConfig[]
  }
  // --- F9 (Providers): CLIs detectados no PATH + providers remotos/API ---
  providers: {
    detectClis: () => CliDetection[]
    listRemote: () => RemoteProviderView[]
    addRemote: (input: RemoteProviderInput) => RemoteProviderView[]
    removeRemote: (id: string) => RemoteProviderView[]
    setKey: (id: string, key: string) => RemoteProviderView[]
    clearKey: (id: string) => RemoteProviderView[]
    testRemote: (id: string) => { ok: boolean; message?: string } | Promise<{ ok: boolean; message?: string }>
  }
  // --- Mídia (geração de imagem/vídeo/voz) — key nunca volta ao renderer (só hasKey). ---
  media: {
    list: () => MediaProviderView[]
    setEnabled: (id: MediaProviderId, enabled: boolean) => MediaProviderView[]
    setKey: (id: MediaProviderId, key: string) => MediaProviderView[]
    clearKey: (id: MediaProviderId) => MediaProviderView[]
  }
  // --- HISTÓRICO (custo/tokens + log de atividade) ---
  history: {
    tokenUsage: (f: TokenUsageFilter) => TokenUsageQueryResult
    activity: (f: ActivityFilter) => ActivityRow[]
    // grava + emite history:changed. Chamado no pty:kill ANTES de telemetry.paneRemoved
    // apagar o estado (é ali que missionId/agentName ainda estão vivos — ver comentário
    // no handler) — nunca em telemetry.paneClosed (evita dobrar contagem, ver tokenUsage.ts).
    recordTokenUsage: (input: TokenUsageInput) => void
    logActivity: (input: ActivityInput) => void
  }
  // --- F8 (StatusService — cockpit de orquestração) ---
  // paneOpened/paneRemoved seguem o MESMO evento que telemetry.paneOpened/paneRemoved
  // (pty:create/pty:kill) — mantém o tracking de currentStep/lastOutputAt do pane vivo.
  status: { get: () => StatusSnapshot; paneOpened: (id: string) => void; paneRemoved: (id: string) => void }
}

type Handler<C extends IpcChannel> = (args: IpcRequest[C]['args'], e: IpcMainInvokeEvent) => IpcRequest[C]['result'] | Promise<IpcRequest[C]['result']>

export function registerIpc(deps: RouterDeps): void {
  const handle = <C extends IpcChannel>(channel: C, fn: Handler<C>) => {
    ipcMain.handle(channel, (e, raw) => {
      if (!deps.isTrustedSender(e)) throw new Error('untrusted sender')
      const schema = (schemaByChannel as Record<string, { parse: (v: unknown) => unknown } | undefined>)[channel]
      const args = schema ? schema.parse(raw) : raw
      return fn(args as IpcRequest[C]['args'], e)
    })
  }

  handle('pty:create', (a) => {
    if (a.origin === 'project') {
      const root = a.projectRoot ?? a.cwd
      if (!isTrusted(root, deps.config.get().trust)) {
        const err = new Error(TRUST_REQUIRED) as Error & { code?: string; projectRoot?: string }
        err.code = TRUST_REQUIRED; err.projectRoot = canonical(root); throw err
      }
    }
    const aug = deps.mcpAugment(a.command, a.cwd, a.id)
    const sk = deps.skillsAugment(a.command, a.profileId, a.id, a.role)
    const spawn = aug.args.length || Object.keys(aug.env).length || sk.args.length || Object.keys(sk.env).length
      ? { ...a, args: [...(a.args ?? []), ...aug.args, ...sk.args], env: { ...a.env, ...aug.env, ...sk.env } }
      : a
    deps.ptyHost.spawn(spawn)
    deps.agentTree.open({ id: a.id, name: a.name ?? a.command, command: a.command, parentId: a.parentId, role: a.role })
    deps.telemetry.paneOpened({ id: a.id, command: a.command, cwd: a.cwd })
    deps.status.paneOpened(a.id)
  })
  handle('pty:write', (a) => { deps.ptyHost.write(a.id, a.data) })
  handle('pty:resize', (a) => { deps.ptyHost.resize(a.id, a.cols, a.rows) })
  // keepScrollback (hibernação): mata o PTY mas preserva o arquivo de scrollback.
  // Fechar pane definitivo chama sem o flag → o delete roda (caminho único da F0).
  // detachPane varre TODOS os roots (paneId é UUID global) — na troca de projeto o
  // root corrente já é o novo quando o renderer manda pty:kill dos panes antigos.
  handle('pty:kill', (a) => {
    deps.revokePaneToken(a.id)
    deps.ptyHost.kill(a.id)
    // HISTÓRICO §anti-double-count: captura o total cumulativo do pane AQUI, antes de
    // agentTree.close/missions.detachPane apagarem missionId/agentName e antes de
    // telemetry.paneRemoved apagar o acumulador. Uma única linha por pane, só na remoção
    // real (não em telemetry.paneClosed — processo pode morrer e reabrir via auto-restart
    // sem o pane sair do grid; ver tokenUsage.ts).
    const snap = deps.telemetry.get()[a.id]
    if (snap && (snap.tokensIn > 0 || snap.tokensOut > 0 || snap.cacheRead > 0 || snap.cacheWrite > 0)) {
      const root = deps.currentProjectRoot()
      const missionId = root ? deps.missions.list(root).find((m) => m.paneIds.includes(a.id))?.id ?? null : null
      deps.history.recordTokenUsage({
        paneId: a.id,
        model: snap.model,
        missionId,
        agentName: deps.agentTree.get(a.id)?.name,
        inputTokens: snap.tokensIn,
        outputTokens: snap.tokensOut,
        cacheReadTokens: snap.cacheRead,
        cacheWriteTokens: snap.cacheWrite,
        costUsd: snap.costUsd,
      })
    }
    deps.agentTree.close(a.id)
    if (!a.keepScrollback) deps.scrollback.delete?.(a.id)
    deps.missions.detachPane(a.id)
    deps.emitMissionsChanged()
    deps.telemetry.paneRemoved(a.id)
    deps.status.paneRemoved(a.id)
  })
  handle('config:get', () => deps.config.get())
  handle('config:set', (a) => { deps.config.set(a.patch) })
  handle('scrollback:save', (a) => { deps.scrollback.save(a.id, a.data) })
  handle('scrollback:load', (a) => deps.scrollback.load(a.id))
  handle('shell:openExternal', (a) => shell.openExternal(a.url))

  const openProject = async (path: string): Promise<ProjectState> => {
    try { return await deps.project.open(path) }
    catch (error) {
      // Electron logs the thrown value, then sends its text to the renderer.
      if (error instanceof ProjectDirectoryError) throw error.message
      throw error
    }
  }
  handle('project:open', async (): Promise<ProjectState | null> => {
    const r = await dialog.showOpenDialog({ properties: ['openDirectory'] })
    if (r.canceled || !r.filePaths[0]) return null
    return openProject(r.filePaths[0])
  })
  handle('project:openPath', (a) => openProject(a.path))
  handle('project:state', () => deps.project.state())
  handle('profiles:setGlobal', async (a) => { deps.config.setGlobalProfiles(a.profiles); return deps.project.state() })
  handle('profiles:getGlobal', () => deps.config.get().globalProfiles)
  handle('maestro:scaffold', async (a) => { await scaffoldMaestroConfig(deps.project.maestroPath(a.path)); return deps.project.state() })
  handle('trust:get', (a) => isTrusted(a.path, deps.config.get().trust))
  handle('trust:grant', async (a) => { deps.config.grantTrust(canonical(a.path)); return deps.project.state() })
  handle('trust:grantParent', async (a) => {
    const parent = dirname(canonical(a.path))
    deps.config.grantTrust(parent); return deps.project.state()
  })
  handle('trust:revoke', async (a) => { deps.config.revokeTrust(canonical(a.path)); return deps.project.state() })

  handle('discussion:start', (a) => deps.discussion.start(a))
  handle('discussion:list', () => deps.discussionStore.list())
  handle('discussion:get', (a) => deps.discussionStore.get(a.id))
  handle('discussion:abort', (a) => { deps.discussion.abort(a.id) })
  handle('discussion:delete', (a) => { deps.discussion.delete(a.id) })
  handle('discussion:approve', (a) => { deps.discussion.approve(a.id, a.approve) })

  handle('queen:info', () => deps.queenInfo())
  ipcMain.on('queen:res', (e, r) => { if (deps.isTrustedSender(e)) deps.bridge.handleResponse(r) })

  const root = () => deps.currentProjectRoot()
  const noRoot = { ok: false, message: 'nenhum projeto aberto' }
  handle('git:status', async () => { const r = root(); return r ? deps.git.status(r) : { isRepo: false, branch: null, ahead: 0, behind: 0, staged: [], unstaged: [], hasRemote: false } })
  handle('git:diff', async (a) => { const r = root(); return r ? deps.git.diff(r, a.file, a.staged) : '' })
  handle('git:stage', async (a) => { const r = root(); return r ? deps.git.stage(r, a.file) : noRoot })
  handle('git:unstage', async (a) => { const r = root(); return r ? deps.git.unstage(r, a.file) : noRoot })
  handle('git:commit', async (a) => { const r = root(); return r ? deps.git.commit(r, a.message) : noRoot })
  handle('git:push', async () => { const r = root(); return r ? deps.git.push(r) : noRoot })
  handle('git:createPR', async (a) => { const r = root(); return r ? deps.git.createPR(r, a.title, a.body) : { ok: false, message: 'nenhum projeto aberto' } })
  handle('git:suggestCommit', async () => {
    const r = root(); if (!r) return { message: '' }
    const p = deps.suggestProfile(); if (!p) return { message: '' }
    return { message: await deps.git.suggestCommit(r, p.command, p.args, p.stdin) }
  })

  handle('files:list', async () => { const r = deps.currentProjectRoot(); return r ? deps.files.listFiles(r) : [] })
  handle('files:search', async (a) => {
    const r = root()
    if (!r) return []
    try { return await deps.files.search(r, a.query, a.opts) }
    catch (error) { throw error instanceof Error ? error.message : 'Não foi possível buscar nos arquivos.' }
  })
  handle('files:read', async (a) => { const r = deps.currentProjectRoot(); return r ? deps.files.read(r, a.path) : { path: a.path, content: '', truncated: false, binary: false } })

  const proot = () => deps.currentProjectRoot()
  const pinsChanged = () => deps.emitPinsChanged()
  handle('pins:list', () => { const r = proot(); return r ? deps.pins.listPins(r) : [] })
  handle('pins:create', (a) => { const r = proot(); if (r) { deps.pins.createPin(r, a.text, a.terminalId); pinsChanged() } return r ? deps.pins.listPins(r) : [] })
  handle('pins:update', (a) => { const r = proot(); if (r) { deps.pins.updatePin(r, a.id, a.text); pinsChanged() } return r ? deps.pins.listPins(r) : [] })
  handle('pins:setDone', (a) => { const r = proot(); if (r) { deps.pins.setPinDone(r, a.id, a.done); pinsChanged() } return r ? deps.pins.listPins(r) : [] })
  handle('pins:delete', (a) => { const r = proot(); if (r) { deps.pins.deletePin(r, a.id); pinsChanged() } return r ? deps.pins.listPins(r) : [] })
  const memChanged = () => deps.emitMemoryChanged()
  handle('memory:list',   () => { const r = proot(); return r ? deps.memory.list(r) : [] })
  handle('memory:write',  (a) => { const r = proot(); if (r) { deps.memory.write(r, { text: a.text, tags: a.tags, author: 'user' }); memChanged() } return r ? deps.memory.list(r) : [] })
  handle('memory:delete', (a) => { const r = proot(); if (r) { deps.memory.remove(r, a.id); memChanged() } return r ? deps.memory.list(r) : [] })

  handle('notes:get', () => { const r = proot(); return r ? deps.pins.getNotes(r) : '' })
  handle('notes:set', (a) => { const r = proot(); if (r) { deps.pins.setNotes(r, a.notes); pinsChanged() } })
  handle('notes:append', (a) => { const r = proot(); if (r) { deps.pins.appendNotes(r, a.chunk); pinsChanged() } })

  handle('app:notify', (a) => { deps.notifyTask(a.title, a.body) })

  // Missões / tasks — root sempre via currentProjectRoot (nunca path do renderer).
  const asViews = (r: string): MissionView[] =>
    deps.missions.list(r).map((m) => ({
      ...m,
      worktreeMissing: m.worktreePath != null && !existsSync(m.worktreePath),
    }))

  handle('mission:create', async (a) => {
    const r = root()
    if (!r) return { ok: false as const, message: 'nenhum projeto aberto' }
    const id = randomUUID()
    let worktreePath: string | undefined
    if (a.useWorktree) {
      const wt = await deps.worktrees.add(r, { id, name: a.name })
      if (!wt.ok) return { ok: false as const, message: wt.message }
      worktreePath = wt.path
    }
    try {
      const mission = deps.missions.create(r, {
        id, name: a.name, mode: a.mode, intake: a.intake, worktreePath, roster: a.roster,
        maestroProfileId: a.maestroProfileId,
      })
      deps.emitMissionsChanged()
      deps.history.logActivity({ category: 'mission', level: 'info', missionId: mission.id, message: `missão "${mission.name}" criada${a.useWorktree ? ' (worktree)' : ''}` })
      return { ok: true as const, mission }
    } catch (e) {
      return { ok: false as const, message: e instanceof Error ? e.message : String(e) }
    }
  })

  handle('mission:list', () => {
    const r = root()
    return r ? asViews(r) : []
  })

  handle('mission:setStatus', (a) => {
    const r = root()
    if (!r) return []
    const m = deps.missions.setStatus(r, a.id, a.status)
    deps.emitMissionsChanged()
    if (m) {
      deps.history.logActivity({
        category: 'mission', level: a.status === 'gate' ? 'warn' : 'info', missionId: m.id,
        message: `missão "${m.name}" → ${a.status}`,
      })
    }
    return asViews(r)
  })

  handle('mission:archive', async (a) => {
    const r = root()
    if (!r) return { ok: false as const, message: 'nenhum projeto aberto' }
    const m = deps.missions.get(r, a.id)
    if (!m) return { ok: false as const, message: 'missão não encontrada' }
    if (m.worktreePath) {
      if (existsSync(m.worktreePath)) {
        const rem = await deps.worktrees.remove(r, m.worktreePath, a.force)
        if (!rem.ok) return { ok: false as const, message: rem.message ?? 'falha ao remover worktree' }
      } else {
        // órfão: pasta sumiu fora do app — só prune (apêndice F2)
        await deps.worktrees.prune(r)
      }
    }
    deps.missions.setStatus(r, a.id, 'archived')
    deps.emitMissionsChanged()
    deps.history.logActivity({ category: 'mission', level: 'info', missionId: a.id, message: `missão "${m.name}" arquivada` })
    return { ok: true as const, paneIds: m.paneIds }
  })

  handle('mission:attachPane', (a) => {
    const r = root()
    if (!r) return
    deps.missions.attachPane(r, a.missionId, a.paneId)
    deps.emitMissionsChanged()
  })

  // F4 §4.11 — decisão humana do gate. Aprova → running + wake "prossiga"; rejeita →
  // mantém em gate + wake com a nota. Acorda o pane orquestrador da missão.
  handle('mission:gate', (a) => {
    const r = root()
    if (!r) throw new Error('nenhum projeto aberto')
    const m = deps.missions.get(r, a.id)
    if (!m) throw new Error('missão não encontrada')
    if (m.status !== 'gate') throw new Error('missão não está aguardando gate')
    const orchId = m.paneIds.find((id) => deps.agentTree.roleOf(id) === 'orchestrator') ?? m.paneIds[0]
    if (a.approve) {
      deps.missions.setStatus(r, a.id, 'running')
      if (orchId) deps.wake.wake(orchId, '[maestro] gate aprovado — prossiga.')
      deps.history.logActivity({ category: 'mission', level: 'info', missionId: a.id, message: `missão "${m.name}" gate aprovado` })
    } else {
      // mantém 'gate'; o maestro ajusta e propõe novo gate
      const note = (a.note ?? '').trim()
      if (orchId) deps.wake.wake(orchId, `[maestro] gate rejeitado${note ? `: ${note}` : ''} — ajuste e proponha novo gate.`)
      deps.history.logActivity({ category: 'mission', level: 'warn', missionId: a.id, message: `missão "${m.name}" gate rejeitado${note ? `: ${note}` : ''}` })
    }
    deps.emitMissionsChanged()
  })

  // F4 §4.12 — injeta preâmbulo/intake no PTY do maestro spawnado pelo wizard.
  // cwd do projeto: briefings longos viram .maestro/briefings/*.md + prompt curto colorido.
  handle('mission:injectBriefing', (a) => {
    deps.briefing.inject(a.paneId, a.briefing, { cwd: root() })
  })

  handle('tasks:list', (a) => {
    const r = root()
    return r ? deps.missions.listTasks(r, a.missionId) : []
  })

  handle('handoffs:list', (a) => {
    const r = root()
    return deps.handoffs.list({ projectRoot: r ?? undefined, missionId: a.missionId, limit: a.limit })
  })

  // F5 §4.12 — skills instaladas + catálogo (marketplace OSS).
  handle('skills:scan', () => deps.skills.scan())
  handle('skills:uninstall', (a) => {
    const list = deps.skills.uninstall(a.id, a.cli)
    deps.emitSkillsChanged()
    return list
  })
  handle('catalog:search', (a) => deps.catalog.search(a.query, a.cli))
  handle('catalog:install', async (a) => {
    const r = await deps.catalog.install(a.id, a.cli)
    if (r.ok) deps.emitSkillsChanged()
    return r
  })
  handle('catalog:refresh', () => deps.catalog.refresh())
  // Packs §item 2 — uninstall de agent/hook pela UI (skill segue via skills:uninstall).
  handle('catalog:uninstall', (a) => {
    const r = deps.catalog.uninstall(a.id, a.type, a.cli)
    if (r.ok) deps.emitSkillsChanged()
    return r
  })

  // F7 §4.12 — hidratação inicial do renderer (atualizações ao vivo via 'telemetry:changed').
  handle('telemetry:get', () => deps.telemetry.get())

  // F8 — StatusService (cockpit de orquestração): hidratação inicial (ao vivo via 'status:changed').
  handle('status:get', () => deps.status.get())

  // F8 §4.10 — receitas + cron (handlers sempre devolvem a lista atualizada, pattern pins:*).
  handle('recipes:list', () => deps.recipes.list())
  handle('recipes:save', (a) => { deps.recipes.save(a.recipe); deps.emitRecipesChanged(); return deps.recipes.list() })
  handle('recipes:delete', (a) => { deps.recipes.delete(a.id); deps.emitRecipesChanged(); return deps.recipes.list() })
  handle('cron:list', () => deps.cron.list())
  handle('cron:create', (a) => { deps.cron.create(a); deps.emitCronChanged(); return deps.cron.list() })
  handle('cron:delete', (a) => { deps.cron.delete(a.id); deps.emitCronChanged(); return deps.cron.list() })
  handle('cron:setEnabled', (a) => { deps.cron.setEnabled(a.id, a.enabled); deps.emitCronChanged(); return deps.cron.list() })
  handle('cron:runNow', (a) => deps.cron.fire(a.id))

  // Catálogos READ-ONLY — sem emit de changed (nunca muta nada, relê o FS a cada chamada).
  handle('catalog:inventory', (a) => deps.inventory(a.kind))

  // F8 — fontes do catálogo (aba Fontes). Sem emit de changed dedicado: a próxima
  // catalog:search/refresh já relê settings.registries a cada chamada (MultiRegistry não
  // mantém estado — ver multiRegistry.ts), então o painel só precisa re-render local.
  handle('registries:list', () => deps.registries.list())
  handle('registries:add', (a) => deps.registries.add(a.name, a.url))
  handle('registries:remove', (a) => deps.registries.remove(a.id))
  handle('registries:toggle', (a) => deps.registries.toggle(a.id, a.enabled))

  // F9 — Providers: CLIs no PATH (read-only) + CRUD de providers remotos/API (key nunca
  // volta ao renderer — só hasKey). Sem emit de changed: painel só, sem push (mesmo molde
  // do catalog:inventory acima).
  handle('providers:detectClis', () => deps.providers.detectClis())
  handle('providers:listRemote', () => deps.providers.listRemote())
  handle('providers:addRemote', (a) => deps.providers.addRemote(a))
  handle('providers:removeRemote', (a) => deps.providers.removeRemote(a.id))
  handle('providers:setKey', (a) => deps.providers.setKey(a.id, a.key))
  handle('providers:clearKey', (a) => deps.providers.clearKey(a.id))
  handle('providers:testRemote', (a) => deps.providers.testRemote(a.id))

  // Mídia — mesmo molde acima (flag/hasKey só; a key nunca volta ao renderer).
  handle('media:listProviders', () => deps.media.list())
  handle('media:setEnabled', (a) => deps.media.setEnabled(a.id, a.enabled))
  handle('media:setKey', (a) => deps.media.setKey(a.id, a.key))
  handle('media:clearKey', (a) => deps.media.clearKey(a.id))

  // HISTÓRICO — leitura read-only (gravação acontece nos pontos de ciclo de vida: pty:kill
  // acima, mission:create/archive acima, agent_invoke/handoff_submit/mission_set_status em
  // queen/tools.ts, exit de pane em index.ts).
  handle('history:tokenUsage', (a) => deps.history.tokenUsage(a))
  handle('history:activity', (a) => deps.history.activity(a))
}

export function makeSenderGuard(rendererUrl: string, webContentsId: () => number | undefined) {
  const expected = new URL(rendererUrl)
  expected.hash = ''
  return (e: Electron.IpcMainInvokeEvent | Electron.IpcMainEvent): boolean => {
    const frame = e.senderFrame
    if (!frame?.url || frame.parent !== null || e.sender.id !== webContentsId()) return false
    try {
      const url = new URL(frame.url)
      url.hash = ''
      return url.href === expected.href
    } catch { return false }
  }
}
