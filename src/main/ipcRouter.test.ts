import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

// Captura os handlers registrados via ipcMain.handle para invocá-los direto.
const handlers = new Map<string, (e: unknown, raw: unknown) => unknown>()
vi.mock('electron', () => ({
  ipcMain: {
    handle: (ch: string, fn: (e: unknown, raw: unknown) => unknown) => handlers.set(ch, fn),
    on: () => {},
  },
  shell: { openExternal: vi.fn() },
  dialog: { showOpenDialog: vi.fn() },
}))

// MissionStore real com electron-store em memória
const mem = new Map<string, unknown>()
vi.mock('electron-store', () => ({
  default: vi.fn(function (this: { get: (k: string) => unknown; set: (k: string, v: unknown) => void }) {
    this.get = (k: string) => mem.get(k)
    this.set = (k: string, v: unknown) => { mem.set(k, v) }
  }),
}))

import { makeSenderGuard, registerIpc, type RouterDeps } from './ipcRouter'
import { dialog, shell } from 'electron'
import { MissionStore } from './missions/missionStore'
import { DiscussionRunner } from './discussion/discussionRunner'
import { DiscussionStore } from './discussion/discussionStore'
import { MockAdapter } from '@shared/discussion/mockAdapter'
import { FileService } from './files/fileService'
import { ProjectManager } from './projectManager'

const ROOT = '/proj/a'

function invoke<T = unknown>(ch: string, raw?: unknown): T | Promise<T> {
  return handlers.get(ch)!( {}, raw ) as T | Promise<T>
}

type WtMocks = {
  add: ReturnType<typeof vi.fn>
  remove: ReturnType<typeof vi.fn>
  prune: ReturnType<typeof vi.fn>
  list: ReturnType<typeof vi.fn>
}

function makeDeps(opts?: {
  root?: string | null
  worktrees?: Partial<WtMocks>
  mcpAugment?: ReturnType<typeof vi.fn>
  skillsAugment?: ReturnType<typeof vi.fn>
  skills?: { scan?: ReturnType<typeof vi.fn>; uninstall?: ReturnType<typeof vi.fn> }
  catalog?: { search?: ReturnType<typeof vi.fn>; install?: ReturnType<typeof vi.fn>; refresh?: ReturnType<typeof vi.fn>; uninstall?: ReturnType<typeof vi.fn> }
  inventory?: ReturnType<typeof vi.fn>
}): {
  deps: RouterDeps
  kill: ReturnType<typeof vi.fn>
  spawn: ReturnType<typeof vi.fn>
  open: ReturnType<typeof vi.fn>
  close: ReturnType<typeof vi.fn>
  get: ReturnType<typeof vi.fn>
  del: ReturnType<typeof vi.fn>
  emitMissionsChanged: ReturnType<typeof vi.fn>
  mcpAugment: ReturnType<typeof vi.fn>
  skillsAugment: ReturnType<typeof vi.fn>
  emitSkillsChanged: ReturnType<typeof vi.fn>
  missions: MissionStore
  worktrees: WtMocks
} {
  const kill = vi.fn()
  const spawn = vi.fn()
  const open = vi.fn()
  const close = vi.fn()
  const get = vi.fn(() => undefined)
  const del = vi.fn()
  const emitMissionsChanged = vi.fn()
  const emitSkillsChanged = vi.fn()
  const mcpAugment = opts?.mcpAugment ?? vi.fn(() => ({ args: [], env: {} }))
  const skillsAugment = opts?.skillsAugment ?? vi.fn(() => ({ args: [], env: {} }))
  const missions = new MissionStore()
  const worktrees: WtMocks = {
    add: vi.fn(async () => ({ ok: true as const, path: '/wt/path', branch: 'maestro/x-abcd' })),
    remove: vi.fn(async () => ({ ok: true as const })),
    prune: vi.fn(async () => {}),
    list: vi.fn(async () => []),
    ...opts?.worktrees,
  }
  const root = opts && 'root' in opts ? opts.root : ROOT
  const deps = {
    ptyHost: { kill, spawn },
    agentTree: { close, open, get },
    scrollback: { delete: del, save: vi.fn(), load: vi.fn() },
    isTrustedSender: () => true,
    missions,
    worktrees,
    emitMissionsChanged,
    handoffs: { list: vi.fn(() => []), add: vi.fn(), get: vi.fn() },
    wake: { wake: vi.fn() },
    briefing: { inject: vi.fn() },
    emitHandoffsChanged: vi.fn(),
    currentProjectRoot: () => root ?? null,
    // stubs mínimos para canais que o registerIpc registra mas não usamos nos testes
    config: { get: () => ({ trust: [] }) },
    project: {},
    discussion: {},
    discussionStore: {},
    queenInfo: () => ({}),
    bridge: { handleResponse: vi.fn() },
    git: {},
    files: {},
    pins: {},
    emitPinsChanged: vi.fn(),
    suggestProfile: () => null,
    notifyTask: vi.fn(),
    mcpAugment,
    revokePaneToken: vi.fn(),
    skillsAugment,
    emitSkillsChanged,
    skills: {
      scan: opts?.skills?.scan ?? vi.fn(() => []),
      uninstall: opts?.skills?.uninstall ?? vi.fn(() => []),
    },
    catalog: {
      search: opts?.catalog?.search ?? vi.fn(async () => ({ items: [], stale: false })),
      install: opts?.catalog?.install ?? vi.fn(async () => ({ ok: true, skills: [] })),
      refresh: opts?.catalog?.refresh ?? vi.fn(async () => ({ ok: true, stale: false })),
      uninstall: opts?.catalog?.uninstall ?? vi.fn(() => ({ ok: true })),
    },
    telemetry: { paneOpened: vi.fn(), paneClosed: vi.fn(), paneRemoved: vi.fn(), get: vi.fn(() => ({})) },
    recipes: {
      list: vi.fn(() => []),
      save: vi.fn(() => ({ id: 'r1' })),
      delete: vi.fn(() => true),
    },
    cron: {
      list: vi.fn(() => []),
      create: vi.fn(() => ({ id: 'j1' })),
      delete: vi.fn(() => true),
      setEnabled: vi.fn(() => ({ id: 'j1', enabled: false })),
      fire: vi.fn(async () => ({ at: 1, ok: true })),
    },
    emitRecipesChanged: vi.fn(),
    emitCronChanged: vi.fn(),
    inventory: opts?.inventory ?? vi.fn(() => []),
    history: {
      tokenUsage: vi.fn(() => ({ rows: [], summary: { byMission: [], byAgent: [], byModel: [], byDay: [], totals: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, costUsd: 0, count: 0 } } })),
      activity: vi.fn(() => []),
      recordTokenUsage: vi.fn(),
      logActivity: vi.fn(),
    },
    status: { get: vi.fn(() => ({ missions: [], orphanPanes: [] })), paneOpened: vi.fn(), paneRemoved: vi.fn() },
  } as unknown as RouterDeps
  return { deps, kill, spawn, open, close, get, del, emitMissionsChanged, mcpAugment, skillsAugment, emitSkillsChanged, missions, worktrees }
}

beforeEach(() => {
  handlers.clear()
  mem.clear()
})

describe('privileged IPC boundary', () => {
  function sender(url: string, id = 12, parent: object | null = null) {
    return { sender: { id }, senderFrame: { url, parent } } as unknown as Electron.IpcMainInvokeEvent
  }

  it('allows the actual top-level document and rejects lookalike origins and subframes', () => {
    // Electron security recommendations 13 and 17 require the intended IPC sender.
    // https://www.electronjs.org/docs/latest/tutorial/security
    const guard = makeSenderGuard('http://localhost:5173', () => 12)
    expect(guard(sender('http://localhost:5173/#pane'))).toBe(true)
    expect(guard(sender('http://localhost:51730/'))).toBe(false)
    expect(guard(sender('http://localhost:5173/other'))).toBe(false)
    expect(guard(sender('http://localhost:5173/', 13))).toBe(false)
    expect(guard(sender('http://localhost:5173/', 12, {}))).toBe(false)
    expect(guard(sender('file:///fixture/renderer/index.html'))).toBe(false)
  })

  it('recognizes only its own packaged file', () => {
    const guard = makeSenderGuard('file:///fixture/renderer/index.html', () => 12)
    expect(guard(sender('file:///fixture/renderer/index.html'))).toBe(true)
    expect(guard(sender('file:///fixture/project/index.html'))).toBe(false)
  })

  it('hands only HTTP(S) links to the system browser', async () => {
    const { deps } = makeDeps()
    vi.mocked(shell.openExternal).mockClear().mockResolvedValue(undefined)
    registerIpc(deps)
    expect(() => invoke('shell:openExternal', { url: 'fixture-handler:open' })).toThrow()
    expect(() => invoke('shell:openExternal', { url: 'file:///fixture/document' })).toThrow()
    expect(shell.openExternal).not.toHaveBeenCalled()
    await invoke('shell:openExternal', { url: 'https://example.invalid/' })
    expect(shell.openExternal).toHaveBeenCalledExactlyOnceWith('https://example.invalid/')
  })
})

describe('project opening IPC', () => {
  it('reports disappeared folders from the picker and recents as a user-facing message', async ({ onTestFinished }) => {
    const fixture = mkdtempSync(join(tmpdir(), 'maestro-project-ipc-'))
    onTestFinished(() => rmSync(fixture, { recursive: true, force: true }))
    const removed = join(fixture, 'removed')
    const { deps } = makeDeps()
    const pushRecentProject = vi.fn()
    deps.project = new ProjectManager({ pushRecentProject } as unknown as RouterDeps['config'], vi.fn())
    registerIpc(deps)
    vi.mocked(dialog.showOpenDialog).mockResolvedValueOnce({ canceled: false, filePaths: [removed] })

    const message = 'A pasta do projeto não está acessível. Verifique se ela existe e tente novamente.'
    await expect(invoke('project:open', undefined)).rejects.toBe(message)
    await expect(invoke('project:openPath', { path: removed })).rejects.toBe(message)
    expect(pushRecentProject).not.toHaveBeenCalled()
  })
})

describe('file search IPC', () => {
  it('passes diagnostics to the renderer separately from a valid empty result', async ({ onTestFinished }) => {
    const root = mkdtempSync(join(tmpdir(), 'maestro-search-ipc-'))
    onTestFinished(() => rmSync(root, { recursive: true, force: true }))
    writeFileSync(join(root, 'fixture.txt'), 'hello\n')
    const { deps } = makeDeps({ root })
    deps.files = new FileService(undefined, () => null)
    registerIpc(deps)
    const opts = { regex: true, caseSensitive: true, wholeWord: false }

    // An open parenthesis starts a group and requires a matching closing parenthesis.
    await expect(invoke('files:search', { query: '(', opts })).rejects.toBe('Expressão regular inválida. Confira a sintaxe e tente novamente.')
    await expect(invoke('files:search', { query: '^absent$', opts })).resolves.toEqual([])
    await expect(invoke('files:search', { query: '^hello$', opts })).resolves.toEqual([
      { path: 'fixture.txt', matches: [{ line: 1, text: 'hello' }] },
    ])
  })
})

describe('ipcRouter ciclo de vida da discussão', () => {
  it.each(['abort', 'delete'] as const)('%s enquanto aguarda aprovação', async (action) => {
    const { deps } = makeDeps()
    const store = new DiscussionStore()
    let signalApprovalGate!: () => void
    const atApprovalGate = new Promise<void>((resolve) => { signalApprovalGate = resolve })
    let nextId = 0
    const discussion = new DiscussionRunner({
      store,
      makeAdapter: () => new MockAdapter((req) => req.role === 'orchestrator'
        ? '{"kind":"decision","title":"Tab policy","body":"Use spaces"}'
        : 'Use spaces for indentation'),
      projectProfileIds: () => [],
      projectRoot: () => null,
      isTrusted: () => true,
      emit: (_id, event) => {
        if (event.type === 'status' && event.status === 'awaiting-approval') signalApprovalGate()
      },
      now: () => 1,
      ids: () => `discussion-fixture-${nextId++}`,
    })
    registerIpc({ ...deps, discussion, discussionStore: store })
    const { id } = await invoke<{ id: string }>('discussion:start', {
      topic: 'Indentation', templateKind: 'decision', orchestratorProfileId: 'moderator',
      participantProfileIds: ['pro', 'con'], autonomous: false,
    })
    await atApprovalGate

    await invoke(`discussion:${action}`, { id })
    await discussion.waitFor(id)

    // Cancelar preserva o histórico. Excluir deve removê-lo mesmo depois de o runner terminar.
    if (action === 'abort') expect(store.get(id)?.status).toBe('aborted')
    else expect(store.get(id)).toBeNull()
  })
})

const ptyCreateBase = {
  id: 'pane-1',
  command: 'claude',
  cwd: '/proj/a',
  cols: 80,
  rows: 24,
  origin: 'user' as const,
}

describe('ipcRouter pty:create (F3 §4.10)', () => {
  it('mcpAugment recebe (command, cwd, terminalId)', async () => {
    const { deps, mcpAugment, spawn } = makeDeps()
    registerIpc(deps)
    await invoke('pty:create', { ...ptyCreateBase, args: ['--print'] })
    expect(mcpAugment).toHaveBeenCalledWith('claude', '/proj/a', 'pane-1')
    expect(spawn).toHaveBeenCalledOnce()
  })

  it('agentTree.open repassa role do payload', async () => {
    const { deps, open } = makeDeps()
    registerIpc(deps)
    await invoke('pty:create', {
      ...ptyCreateBase,
      name: 'Orch',
      parentId: 'parent-1',
      role: 'orchestrator',
    })
    expect(open).toHaveBeenCalledWith({
      id: 'pane-1',
      name: 'Orch',
      command: 'claude',
      parentId: 'parent-1',
      role: 'orchestrator',
    })
  })

  it('agentTree.open sem role → role undefined (retrocompat)', async () => {
    const { deps, open } = makeDeps()
    registerIpc(deps)
    await invoke('pty:create', ptyCreateBase)
    expect(open).toHaveBeenCalledWith({
      id: 'pane-1',
      name: 'claude',
      command: 'claude',
      parentId: undefined,
      role: undefined,
    })
  })

  it('mcpAugment com args/env mescla no spawn', async () => {
    const mcpAugment = vi.fn(() => ({
      args: ['--mcp-config', '/cfg.json'],
      env: { MAESTRO_MCP_URL: 'http://127.0.0.1/mcp?tid=pane-1' },
    }))
    const { deps, spawn } = makeDeps({ mcpAugment })
    registerIpc(deps)
    await invoke('pty:create', { ...ptyCreateBase, args: ['--print'], env: { FOO: '1' } })
    expect(spawn).toHaveBeenCalledWith(expect.objectContaining({
      id: 'pane-1',
      args: ['--print', '--mcp-config', '/cfg.json'],
      env: { FOO: '1', MAESTRO_MCP_URL: 'http://127.0.0.1/mcp?tid=pane-1' },
    }))
  })

  it('skillsAugment recebe (command, profileId, paneId=a.id, role)', async () => {
    const { deps, skillsAugment } = makeDeps()
    registerIpc(deps)
    await invoke('pty:create', { ...ptyCreateBase, profileId: 'executor-1', role: 'executor' })
    expect(skillsAugment).toHaveBeenCalledWith('claude', 'executor-1', 'pane-1', 'executor')
  })

  it('skillsAugment com args/env mescla no spawn junto do mcpAugment', async () => {
    const skillsAugment = vi.fn(() => ({
      args: ['--settings', '/userdata/skills/skill-gate-settings.json'],
      env: { MAESTRO_ALLOWED_SKILLS: 'a,b' },
    }))
    const { deps, spawn } = makeDeps({ skillsAugment })
    registerIpc(deps)
    await invoke('pty:create', { ...ptyCreateBase, args: ['--print'], env: { FOO: '1' } })
    expect(spawn).toHaveBeenCalledWith(expect.objectContaining({
      args: ['--print', '--settings', '/userdata/skills/skill-gate-settings.json'],
      env: { FOO: '1', MAESTRO_ALLOWED_SKILLS: 'a,b' },
    }))
  })
})

describe('ipcRouter skills:* / catalog:* (F5 §4.12)', () => {
  it('skills:scan delega ao dep', async () => {
    const scan = vi.fn(() => [{ id: 'x' }])
    const { deps } = makeDeps({ skills: { scan } })
    registerIpc(deps)
    const r = await invoke('skills:scan')
    expect(r).toEqual([{ id: 'x' }])
    expect(scan).toHaveBeenCalled()
  })

  it('skills:uninstall delega e emite skills:changed', async () => {
    const uninstall = vi.fn(() => [{ id: 'y' }])
    const { deps, emitSkillsChanged } = makeDeps({ skills: { uninstall } })
    registerIpc(deps)
    const r = await invoke('skills:uninstall', { id: 'x', cli: 'claude' })
    expect(uninstall).toHaveBeenCalledWith('x', 'claude')
    expect(r).toEqual([{ id: 'y' }])
    expect(emitSkillsChanged).toHaveBeenCalled()
  })

  it('skills:uninstall inválido (sem presence user+managed) → rejeição, sem emitir skills:changed', async () => {
    const uninstall = vi.fn(() => { throw new Error('skill não gerenciada pelo Maestro ou fora do escopo user — remova manualmente') })
    const { deps, emitSkillsChanged } = makeDeps({ skills: { uninstall } })
    registerIpc(deps)
    expect(() => invoke('skills:uninstall', { id: 'x', cli: 'claude' })).toThrow(/não gerenciada pelo Maestro/)
    expect(emitSkillsChanged).not.toHaveBeenCalled()
  })

  it('catalog:search delega ao dep com query/cli', async () => {
    const search = vi.fn(async () => ({ items: [{ id: 'z' }], stale: true }))
    const { deps } = makeDeps({ catalog: { search } })
    registerIpc(deps)
    const r = await invoke('catalog:search', { query: 'foo', cli: 'codex' })
    expect(search).toHaveBeenCalledWith('foo', 'codex')
    expect(r).toEqual({ items: [{ id: 'z' }], stale: true })
  })

  it('catalog:install ok → emite skills:changed', async () => {
    const install = vi.fn(async () => ({ ok: true, skills: [{ id: 'w' }] }))
    const { deps, emitSkillsChanged } = makeDeps({ catalog: { install } })
    registerIpc(deps)
    const r = await invoke('catalog:install', { id: 'w', cli: 'claude' })
    expect(install).toHaveBeenCalledWith('w', 'claude')
    expect(r).toEqual({ ok: true, skills: [{ id: 'w' }] })
    expect(emitSkillsChanged).toHaveBeenCalled()
  })

  it('catalog:install falho → não emite skills:changed', async () => {
    const install = vi.fn(async () => ({ ok: false, message: 'erro', skills: [] }))
    const { deps, emitSkillsChanged } = makeDeps({ catalog: { install } })
    registerIpc(deps)
    const r = await invoke('catalog:install', { id: 'w', cli: 'claude' })
    expect(r).toEqual({ ok: false, message: 'erro', skills: [] })
    expect(emitSkillsChanged).not.toHaveBeenCalled()
  })

  it('catalog:refresh delega ao dep', async () => {
    const refresh = vi.fn(async () => ({ ok: true, stale: false }))
    const { deps } = makeDeps({ catalog: { refresh } })
    registerIpc(deps)
    const r = await invoke('catalog:refresh')
    expect(refresh).toHaveBeenCalled()
    expect(r).toEqual({ ok: true, stale: false })
  })

  // Packs §item 2 — uninstall de agent/hook pela UI.
  it('catalog:uninstall ok → delega com type e emite skills:changed', async () => {
    const uninstall = vi.fn(() => ({ ok: true }))
    const { deps, emitSkillsChanged } = makeDeps({ catalog: { uninstall } })
    registerIpc(deps)
    const r = await invoke('catalog:uninstall', { id: 'ag1', type: 'agent', cli: 'claude' })
    expect(uninstall).toHaveBeenCalledWith('ag1', 'agent', 'claude')
    expect(r).toEqual({ ok: true })
    expect(emitSkillsChanged).toHaveBeenCalled()
  })

  it('catalog:uninstall falho → não emite skills:changed', async () => {
    const uninstall = vi.fn(() => ({ ok: false, message: 'erro' }))
    const { deps, emitSkillsChanged } = makeDeps({ catalog: { uninstall } })
    registerIpc(deps)
    const r = await invoke('catalog:uninstall', { id: 'hk1', type: 'hook', cli: 'claude' })
    expect(r).toEqual({ ok: false, message: 'erro' })
    expect(emitSkillsChanged).not.toHaveBeenCalled()
  })
})

describe('ipcRouter pty:kill (keepScrollback)', () => {
  it('sem keepScrollback → apaga o scrollback + detachPane + emit', () => {
    const { deps, kill, del, emitMissionsChanged, missions } = makeDeps()
    missions.create(ROOT, { name: 'M', mode: 'free', intake: '' })
    const m = missions.list(ROOT)[0]
    missions.attachPane(ROOT, m.id, 'pane-1')
    registerIpc(deps)
    handlers.get('pty:kill')!({}, { id: 'pane-1' })
    expect(kill).toHaveBeenCalledWith('pane-1')
    expect(del).toHaveBeenCalledWith('pane-1')
    expect(missions.get(ROOT, m.id)!.paneIds).toEqual([])
    expect(emitMissionsChanged).toHaveBeenCalled()
  })
  it('keepScrollback:false → apaga o scrollback', () => {
    const { deps, del } = makeDeps()
    registerIpc(deps)
    handlers.get('pty:kill')!({}, { id: 'pane-1', keepScrollback: false })
    expect(del).toHaveBeenCalledWith('pane-1')
  })
  it('keepScrollback:true → NÃO apaga o scrollback, mas detach', () => {
    const { deps, kill, del, emitMissionsChanged } = makeDeps()
    registerIpc(deps)
    handlers.get('pty:kill')!({}, { id: 'pane-1', keepScrollback: true })
    expect(kill).toHaveBeenCalledWith('pane-1')
    expect(del).not.toHaveBeenCalled()
    expect(emitMissionsChanged).toHaveBeenCalled()
  })
  it('detachPane varre todos os roots (troca de projeto)', () => {
    const { deps, missions } = makeDeps({ root: '/proj/b' })
    const ma = missions.create('/proj/a', { name: 'A', mode: 'free', intake: '' })
    missions.attachPane('/proj/a', ma.id, 'pane-old')
    registerIpc(deps)
    handlers.get('pty:kill')!({}, { id: 'pane-old' })
    // root corrente é B, mas o pane da missão de A foi removido
    expect(missions.get('/proj/a', ma.id)!.paneIds).toEqual([])
  })
})

describe('ipcRouter telemetry:* (F7 §4.12)', () => {
  it('pty:create chama telemetry.paneOpened(id, command, cwd)', async () => {
    const { deps } = makeDeps()
    registerIpc(deps)
    await invoke('pty:create', { ...ptyCreateBase })
    expect(deps.telemetry.paneOpened).toHaveBeenCalledWith({ id: 'pane-1', command: 'claude', cwd: '/proj/a' })
  })
  it('pty:kill chama telemetry.paneRemoved(id) — usuário tirou o pane do grid, diferente do onExit (paneClosed)', () => {
    const { deps } = makeDeps()
    registerIpc(deps)
    handlers.get('pty:kill')!({}, { id: 'pane-1', keepScrollback: true })
    expect(deps.telemetry.paneRemoved).toHaveBeenCalledWith('pane-1')
    expect(deps.telemetry.paneClosed).not.toHaveBeenCalled()
  })
  it('telemetry:get devolve o snapshot do service', async () => {
    const { deps } = makeDeps()
    ;(deps.telemetry.get as ReturnType<typeof vi.fn>).mockReturnValue({ 'pane-1': { paneId: 'pane-1', source: 'estimate' } })
    registerIpc(deps)
    const snap = await invoke('telemetry:get', undefined)
    expect(snap).toEqual({ 'pane-1': { paneId: 'pane-1', source: 'estimate' } })
  })
})

describe('ipcRouter mission:* / tasks:list', () => {
  it('mission:create sem projeto → ok:false', async () => {
    const { deps, worktrees, emitMissionsChanged } = makeDeps({ root: null })
    registerIpc(deps)
    const r = await invoke<{ ok: false; message: string }>('mission:create', {
      name: 'X', mode: 'free', intake: '', useWorktree: false,
    })
    expect(r).toEqual({ ok: false, message: 'nenhum projeto aberto' })
    expect(worktrees.add).not.toHaveBeenCalled()
    expect(emitMissionsChanged).not.toHaveBeenCalled()
  })

  it('mission:create sem worktree persiste draft e emite push', async () => {
    const { deps, missions, worktrees, emitMissionsChanged } = makeDeps()
    registerIpc(deps)
    const r = await invoke<{ ok: true; mission: { name: string; status: string; worktreePath?: string } }>('mission:create', {
      name: 'Auth', mode: 'free', intake: 'fix login', useWorktree: false,
    })
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.mission.name).toBe('Auth')
    expect(r.mission.status).toBe('draft')
    expect(r.mission.worktreePath).toBeUndefined()
    expect(worktrees.add).not.toHaveBeenCalled()
    expect(missions.list(ROOT)).toHaveLength(1)
    expect(emitMissionsChanged).toHaveBeenCalledOnce()
  })

  it('mission:create com worktree: add falha → não persiste', async () => {
    const { deps, missions, emitMissionsChanged } = makeDeps({
      worktrees: {
        add: vi.fn(async () => ({ ok: false as const, message: 'git: fatal' })),
      },
    })
    registerIpc(deps)
    const r = await invoke<{ ok: false; message: string }>('mission:create', {
      name: 'Auth', mode: 'free', intake: '', useWorktree: true,
    })
    expect(r).toEqual({ ok: false, message: 'git: fatal' })
    expect(missions.list(ROOT)).toHaveLength(0)
    expect(emitMissionsChanged).not.toHaveBeenCalled()
  })

  it('mission:create com worktree: sucesso grava worktreePath', async () => {
    const wtPath = '/proj/a-worktrees/auth-abcd1234'
    const { deps, worktrees } = makeDeps({
      worktrees: {
        add: vi.fn(async () => ({ ok: true as const, path: wtPath, branch: 'maestro/auth-abcd1234' })),
      },
    })
    registerIpc(deps)
    const r = await invoke<{ ok: true; mission: { worktreePath?: string; id: string } }>('mission:create', {
      name: 'Auth', mode: 'squad', intake: 'x', useWorktree: true,
    })
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.mission.worktreePath).toBe(wtPath)
    expect(worktrees.add).toHaveBeenCalledWith(ROOT, { id: r.mission.id, name: 'Auth' })
  })

  it('mission:list marca worktreeMissing quando pasta sumiu', async () => {
    const { deps, missions } = makeDeps()
    const ghost = join(tmpdir(), 'maestro-wt-missing-' + Date.now())
    missions.create(ROOT, {
      name: 'Ghost', mode: 'free', intake: '', worktreePath: ghost,
    })
    // pasta não existe
    registerIpc(deps)
    const list = await invoke<Array<{ worktreeMissing?: boolean; name: string }>>('mission:list')
    expect(list).toHaveLength(1)
    expect(list[0].worktreeMissing).toBe(true)
  })

  it('mission:list com worktree existente → worktreeMissing false', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'maestro-wt-'))
    try {
      const { deps, missions } = makeDeps()
      missions.create(ROOT, { name: 'Ok', mode: 'free', intake: '', worktreePath: dir })
      registerIpc(deps)
      const list = await invoke<Array<{ worktreeMissing: boolean }>>('mission:list')
      expect(list[0].worktreeMissing).toBe(false)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('mission:setStatus atualiza e devolve lista + emit', async () => {
    const { deps, missions, emitMissionsChanged } = makeDeps()
    const m = missions.create(ROOT, { name: 'M', mode: 'free', intake: '' })
    registerIpc(deps)
    const list = await invoke<Array<{ id: string; status: string }>>('mission:setStatus', {
      id: m.id, status: 'gate',
    })
    expect(list[0].status).toBe('gate')
    expect(missions.get(ROOT, m.id)!.status).toBe('gate')
    expect(emitMissionsChanged).toHaveBeenCalled()
  })

  it('mission:archive remove worktree e arquiva, devolve paneIds', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'maestro-wt-'))
    try {
      const { deps, missions, worktrees, emitMissionsChanged } = makeDeps()
      const m = missions.create(ROOT, { name: 'M', mode: 'free', intake: '', worktreePath: dir })
      missions.attachPane(ROOT, m.id, 'p1')
      missions.attachPane(ROOT, m.id, 'p2')
      registerIpc(deps)
      const r = await invoke<{ ok: true; paneIds: string[] }>('mission:archive', { id: m.id })
      expect(r).toEqual({ ok: true, paneIds: ['p1', 'p2'] })
      expect(worktrees.remove).toHaveBeenCalledWith(ROOT, dir, undefined)
      expect(missions.get(ROOT, m.id)!.status).toBe('archived')
      expect(emitMissionsChanged).toHaveBeenCalled()
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('mission:archive com worktree sujo → ok:false sem arquivar', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'maestro-wt-'))
    try {
      const { deps, missions, emitMissionsChanged } = makeDeps({
        worktrees: {
          remove: vi.fn(async () => ({ ok: false as const, message: 'contains modified or untracked files' })),
        },
      })
      const m = missions.create(ROOT, { name: 'M', mode: 'free', intake: '', worktreePath: dir })
      registerIpc(deps)
      const r = await invoke<{ ok: false; message: string }>('mission:archive', { id: m.id })
      expect(r.ok).toBe(false)
      if (r.ok) return
      expect(r.message).toMatch(/modified|untracked/)
      expect(missions.get(ROOT, m.id)!.status).toBe('draft')
      expect(emitMissionsChanged).not.toHaveBeenCalled()
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('mission:archive force repassa force ao remove', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'maestro-wt-'))
    try {
      const { deps, missions, worktrees } = makeDeps()
      const m = missions.create(ROOT, { name: 'M', mode: 'free', intake: '', worktreePath: dir })
      registerIpc(deps)
      const r = await invoke<{ ok: true }>('mission:archive', { id: m.id, force: true })
      expect(r.ok).toBe(true)
      expect(worktrees.remove).toHaveBeenCalledWith(ROOT, dir, true)
      expect(missions.get(ROOT, m.id)!.status).toBe('archived')
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('mission:archive com worktree órfão → prune, sem remove, arquiva', async () => {
    const ghost = join(tmpdir(), 'maestro-orphan-wt-' + Date.now())
    const { deps, missions, worktrees } = makeDeps()
    const m = missions.create(ROOT, { name: 'M', mode: 'free', intake: '', worktreePath: ghost })
    registerIpc(deps)
    const r = await invoke<{ ok: true; paneIds: string[] }>('mission:archive', { id: m.id })
    expect(r.ok).toBe(true)
    expect(worktrees.remove).not.toHaveBeenCalled()
    expect(worktrees.prune).toHaveBeenCalledWith(ROOT)
    expect(missions.get(ROOT, m.id)!.status).toBe('archived')
  })

  it('mission:archive sem worktree só arquiva', async () => {
    const { deps, missions, worktrees } = makeDeps()
    const m = missions.create(ROOT, { name: 'M', mode: 'free', intake: '' })
    registerIpc(deps)
    const r = await invoke<{ ok: true; paneIds: string[] }>('mission:archive', { id: m.id })
    expect(r).toEqual({ ok: true, paneIds: [] })
    expect(worktrees.remove).not.toHaveBeenCalled()
    expect(missions.get(ROOT, m.id)!.status).toBe('archived')
  })

  it('mission:attachPane promove draft→running e emite', async () => {
    const { deps, missions, emitMissionsChanged } = makeDeps()
    const m = missions.create(ROOT, { name: 'M', mode: 'free', intake: '' })
    registerIpc(deps)
    await invoke('mission:attachPane', { missionId: m.id, paneId: 'pane-x' })
    const got = missions.get(ROOT, m.id)!
    expect(got.paneIds).toEqual(['pane-x'])
    expect(got.status).toBe('running')
    expect(emitMissionsChanged).toHaveBeenCalled()
  })

  it('tasks:list filtra por missionId', async () => {
    const { deps, missions } = makeDeps()
    const m1 = missions.create(ROOT, { name: 'A', mode: 'free', intake: '' })
    const m2 = missions.create(ROOT, { name: 'B', mode: 'free', intake: '' })
    missions.createTask(ROOT, { missionId: m1.id, titulo: 't1', autor: 'a' })
    missions.createTask(ROOT, { missionId: m2.id, titulo: 't2', autor: 'b' })
    registerIpc(deps)
    const all = await invoke<Array<{ titulo: string }>>('tasks:list', {})
    expect(all).toHaveLength(2)
    const only = await invoke<Array<{ titulo: string }>>('tasks:list', { missionId: m1.id })
    expect(only).toEqual([expect.objectContaining({ titulo: 't1' })])
  })

  it('tasks:list sem projeto → []', async () => {
    const { deps } = makeDeps({ root: null })
    registerIpc(deps)
    expect(await invoke('tasks:list', {})).toEqual([])
  })
})

describe('ipcRouter recipes:* / cron:* (F8 §4.10)', () => {
  it('recipes:save chama o store, emite recipes:changed e devolve a lista', async () => {
    const { deps } = makeDeps()
    registerIpc(deps)
    const r = await invoke('recipes:save', { recipe: { name: 'X', mode: 'free', roster: [{ role: 'executor' }], intake: [], gates: [] } })
    expect(deps.recipes.save).toHaveBeenCalled()
    expect(deps.emitRecipesChanged).toHaveBeenCalled()
    expect(r).toEqual([])
  })

  it('recipes:delete chama o store e emite recipes:changed', async () => {
    const { deps } = makeDeps()
    registerIpc(deps)
    await invoke('recipes:delete', { id: 'r1' })
    expect(deps.recipes.delete).toHaveBeenCalledWith('r1')
    expect(deps.emitRecipesChanged).toHaveBeenCalled()
  })

  it('cron:create chama o service e emite cron:changed', async () => {
    const { deps } = makeDeps()
    registerIpc(deps)
    await invoke('cron:create', { name: 'x', schedule: '0 7 * * *', action: { kind: 'recipe', recipeId: 'r1' } })
    expect(deps.cron.create).toHaveBeenCalled()
    expect(deps.emitCronChanged).toHaveBeenCalled()
  })

  it('cron:setEnabled chama o service e emite cron:changed', async () => {
    const { deps } = makeDeps()
    registerIpc(deps)
    await invoke('cron:setEnabled', { id: 'j1', enabled: false })
    expect(deps.cron.setEnabled).toHaveBeenCalledWith('j1', false)
    expect(deps.emitCronChanged).toHaveBeenCalled()
  })

  it('cron:runNow delega ao service.fire e NÃO emite (fire já emite via onChanged interno)', async () => {
    const { deps } = makeDeps()
    registerIpc(deps)
    const r = await invoke('cron:runNow', { id: 'j1' })
    expect(deps.cron.fire).toHaveBeenCalledWith('j1')
    expect(r).toEqual({ at: 1, ok: true })
    expect(deps.emitCronChanged).not.toHaveBeenCalled()
  })
})

describe('ipcRouter HISTÓRICO — pty:kill grava tokenUsage / mission:create-archive logam atividade', () => {
  it('pty:kill com telemetria com tokens → recordTokenUsage ANTES do cleanup (missionId/agentName ainda vivos)', () => {
    const { deps, missions, get } = makeDeps()
    const m = missions.create(ROOT, { name: 'M', mode: 'free', intake: '' })
    missions.attachPane(ROOT, m.id, 'pane-1')
    get.mockReturnValue({ id: 'pane-1', name: 'reviewer-1' })
    ;(deps.telemetry.get as ReturnType<typeof vi.fn>).mockReturnValue({
      'pane-1': { paneId: 'pane-1', source: 'claude', tokensIn: 100, tokensOut: 50, cacheRead: 5, cacheWrite: 2, costUsd: 0.01, model: 'claude-sonnet-5', updatedAt: 1 },
    })
    registerIpc(deps)
    handlers.get('pty:kill')!({}, { id: 'pane-1' })
    expect(deps.history.recordTokenUsage).toHaveBeenCalledWith({
      paneId: 'pane-1', model: 'claude-sonnet-5', missionId: m.id, agentName: 'reviewer-1',
      inputTokens: 100, outputTokens: 50, cacheReadTokens: 5, cacheWriteTokens: 2, costUsd: 0.01,
    })
  })

  it('pty:kill sem tokens (source none/estimate zerado) → NÃO grava tokenUsage', () => {
    const { deps } = makeDeps()
    ;(deps.telemetry.get as ReturnType<typeof vi.fn>).mockReturnValue({
      'pane-1': { paneId: 'pane-1', source: 'none', tokensIn: 0, tokensOut: 0, cacheRead: 0, cacheWrite: 0, costUsd: null, updatedAt: 1 },
    })
    registerIpc(deps)
    handlers.get('pty:kill')!({}, { id: 'pane-1' })
    expect(deps.history.recordTokenUsage).not.toHaveBeenCalled()
  })

  it('mission:create ok → history.logActivity registra criação', async () => {
    const { deps } = makeDeps()
    registerIpc(deps)
    await invoke('mission:create', { name: 'Auth', mode: 'free', intake: 'x', useWorktree: false })
    expect(deps.history.logActivity).toHaveBeenCalledWith(expect.objectContaining({ category: 'mission', level: 'info', message: expect.stringContaining('"Auth" criada') }))
  })

  it('mission:archive ok → history.logActivity registra arquivamento', async () => {
    const { deps, missions } = makeDeps()
    const m = missions.create(ROOT, { name: 'Auth', mode: 'free', intake: '' })
    registerIpc(deps)
    await invoke('mission:archive', { id: m.id })
    expect(deps.history.logActivity).toHaveBeenCalledWith(expect.objectContaining({ category: 'mission', missionId: m.id, message: expect.stringContaining('"Auth" arquivada') }))
  })

  it('mission:setStatus ok → history.logActivity registra transição (gate → warn)', async () => {
    const { deps, missions } = makeDeps()
    const m = missions.create(ROOT, { name: 'Auth', mode: 'free', intake: '' })
    registerIpc(deps)
    await invoke('mission:setStatus', { id: m.id, status: 'gate' })
    expect(deps.history.logActivity).toHaveBeenCalledWith(
      expect.objectContaining({ category: 'mission', level: 'warn', missionId: m.id, message: expect.stringContaining('"Auth" → gate') }),
    )
  })

  it('mission:setStatus ok → history.logActivity registra transição (running → info)', async () => {
    const { deps, missions } = makeDeps()
    const m = missions.create(ROOT, { name: 'Auth', mode: 'free', intake: '' })
    registerIpc(deps)
    await invoke('mission:setStatus', { id: m.id, status: 'running' })
    expect(deps.history.logActivity).toHaveBeenCalledWith(
      expect.objectContaining({ category: 'mission', level: 'info', missionId: m.id, message: expect.stringContaining('"Auth" → running') }),
    )
  })

  it('mission:gate aprovado → history.logActivity registra info', async () => {
    const { deps, missions } = makeDeps()
    const m = missions.create(ROOT, { name: 'Auth', mode: 'free', intake: '' })
    missions.setStatus(ROOT, m.id, 'gate')
    registerIpc(deps)
    await invoke('mission:gate', { id: m.id, approve: true })
    expect(deps.history.logActivity).toHaveBeenCalledWith(
      expect.objectContaining({ category: 'mission', level: 'info', missionId: m.id, message: expect.stringContaining('"Auth" gate aprovado') }),
    )
  })

  it('mission:gate rejeitado com nota → history.logActivity registra warn com a nota', async () => {
    const { deps, missions } = makeDeps()
    const m = missions.create(ROOT, { name: 'Auth', mode: 'free', intake: '' })
    missions.setStatus(ROOT, m.id, 'gate')
    registerIpc(deps)
    await invoke('mission:gate', { id: m.id, approve: false, note: 'faltou teste' })
    expect(deps.history.logActivity).toHaveBeenCalledWith(
      expect.objectContaining({ category: 'mission', level: 'warn', missionId: m.id, message: expect.stringContaining('"Auth" gate rejeitado: faltou teste') }),
    )
  })

  it('history:tokenUsage / history:activity delegam ao dep com os filtros recebidos', async () => {
    const { deps } = makeDeps()
    registerIpc(deps)
    await invoke('history:tokenUsage', { missionId: 'm1' })
    expect(deps.history.tokenUsage).toHaveBeenCalledWith({ missionId: 'm1' })
    await invoke('history:activity', { category: 'pane' })
    expect(deps.history.activity).toHaveBeenCalledWith({ category: 'pane' })
  })
})

describe('ipcRouter catalog:inventory (Catálogos READ-ONLY)', () => {
  it('delega ao inventory(kind) com o kind pedido', async () => {
    const inventory = vi.fn(() => [{ kind: 'mcp', name: 'brave', cli: ['claude'], scope: 'user' }])
    const { deps } = makeDeps({ inventory })
    registerIpc(deps)
    const r = await invoke('catalog:inventory', { kind: 'mcps' })
    expect(inventory).toHaveBeenCalledWith('mcps')
    expect(r).toEqual([{ kind: 'mcp', name: 'brave', cli: ['claude'], scope: 'user' }])
  })
})
