import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, rmSync, existsSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const { mockStore, data } = vi.hoisted(() => {
  const data: Record<string, unknown> = {}
  const mockStore = { get: (k: string) => data[k], set: vi.fn((k: string, v: unknown) => { data[k] = v }) }
  return { mockStore, data }
})
vi.mock('electron-store', () => ({ default: vi.fn(function () { return mockStore }) }))

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { registerQueenTools } from './tools'
import { Mailbox } from './mailbox'
import { AgentTree } from './agentTree'
import { PinsStore } from '../pins/pinsStore'
import { MemoryStore } from '../memory/memoryStore'
import { MissionStore } from '../missions/missionStore'
import { HandoffStore } from './handoffStore'
import { SquadRuntime } from './squadRuntime'
import { WakeWriter } from './wake'
import { BriefingInjector } from './briefing'

beforeEach(() => {
  // PinsStore e MissionStore compartilham o mock e a chave byProject — limpa entre testes.
  for (const k of Object.keys(data)) delete data[k]
  mockStore.set.mockClear()
})

function deps(over: Partial<Parameters<typeof registerQueenTools>[1]> = {}) {
  const agentTree = new AgentTree(() => 1)
  return {
    discussionRunner: { start: vi.fn().mockResolvedValue({ id: 'd1' }) },
    discussionStore: { list: () => [], get: () => null },
    effectiveEntries: () => ({ claude: { command: 'claude' } }),
    currentProject: () => null,
    isTrusted: () => true,
    mailbox: new Mailbox(() => 'm1', () => 1),
    bridge: { request: vi.fn().mockResolvedValue([{ id: 't1' }]) },
    notify: vi.fn(),
    agentTree,
    pins: new PinsStore(),
    onPinsChanged: vi.fn(),
    memory: new MemoryStore(),
    onMemoryChanged: vi.fn(),
    missions: new MissionStore(),
    worktrees: { add: vi.fn(), remove: vi.fn(), list: vi.fn(), prune: vi.fn() },
    onMissionsChanged: vi.fn(),
    roleOf: (id: string) => agentTree.roleOf(id),
    hasTerminal: (id: string) => agentTree.get(id) !== undefined,
    handoffs: new HandoffStore(() => 1),
    squad: new SquadRuntime({ kill: vi.fn(async () => {}) }),
    wake: new WakeWriter({ write: vi.fn(), isRunning: (id: string) => agentTree.get(id)?.status === 'running' }),
    briefing: new BriefingInjector({ write: vi.fn() }),
    paneRole: (id: string) => agentTree.roleOf(id) ?? null,
    missionOf: () => null,
    resolveAgent: (name: string) => ({ profileId: name, agentName: name }),
    onHandoffsChanged: vi.fn(),
    catalog: { search: vi.fn().mockResolvedValue([]), install: vi.fn().mockResolvedValue({ path: '/skills/x' }) },
    recipes: { list: () => [], get: () => null, save: vi.fn() },
    cron: { create: vi.fn(), list: () => [], delete: vi.fn() },
    onRecipesChanged: vi.fn(),
    onCronChanged: vi.fn(),
    media: {
      list: () => [],
      isReady: () => false,
      reveal: () => null,
      defaultFor: () => null,
    },
    history: { logActivity: vi.fn() },
    ...over,
  } as Parameters<typeof registerQueenTools>[1]
}

// helper: find a registered tool's handler via the McpServer internal registry by calling listTools through a connected client is heavy;
// instead registerQueenTools returns a map of name->handler for direct unit testing.
describe('registerQueenTools', () => {
  it('registra as 45 tools e devolve o mapa de handlers (sem identidade: sem agent_invoke)', () => {
    const mcp = new McpServer({ name: 't', version: '1' })
    const handlers = registerQueenTools(mcp, deps())
    // 31 (F0-F4) + catalog_search + catalog_install + memory_write + memory_read (F6) +
    // recipe_list/recipe_get/recipe_save/cron_create/cron_list/cron_delete (F8) +
    // image_generate/video_generate/audio_generate/media_providers (Mídia);
    // agent_invoke só p/ orquestrador identificado
    expect(Object.keys(handlers).length).toBe(45)
    expect(handlers['notify']).toBeTypeOf('function')
    expect(handlers['mission_create']).toBeTypeOf('function')
    expect(handlers['task_list']).toBeTypeOf('function')
    expect(handlers['handoff_submit']).toBeTypeOf('function')
    expect(handlers['handoff_list']).toBeTypeOf('function')
    expect(handlers['catalog_search']).toBeTypeOf('function')
    expect(handlers['catalog_install']).toBeTypeOf('function')
    expect(handlers['memory_write']).toBeTypeOf('function')
    expect(handlers['memory_read']).toBeTypeOf('function')
    expect(handlers['recipe_list']).toBeTypeOf('function')
    expect(handlers['recipe_get']).toBeTypeOf('function')
    expect(handlers['recipe_save']).toBeTypeOf('function')
    expect(handlers['cron_create']).toBeTypeOf('function')
    expect(handlers['cron_list']).toBeTypeOf('function')
    expect(handlers['cron_delete']).toBeTypeOf('function')
    expect(handlers['image_generate']).toBeTypeOf('function')
    expect(handlers['video_generate']).toBeTypeOf('function')
    expect(handlers['audio_generate']).toBeTypeOf('function')
    expect(handlers['media_providers']).toBeTypeOf('function')
    expect(handlers['agent_invoke']).toBeUndefined()
  })
  it('notify chama deps.notify e retorna texto', async () => {
    const mcp = new McpServer({ name: 't', version: '1' })
    const d = deps(); const handlers = registerQueenTools(mcp, d)
    const r = await handlers['notify']({ title: 'T', body: 'B' })
    expect(d.notify).toHaveBeenCalledWith('T', 'B')
    expect(r.isError).toBeFalsy()
  })
  it('send_message + read_inbox via mailbox', async () => {
    const mcp = new McpServer({ name: 't', version: '1' })
    const d = deps(); const handlers = registerQueenTools(mcp, d)
    await handlers['send_message']({ from: 'a', to: 'b', text: 'hi' })
    const r = await handlers['read_inbox']({ agent: 'b' })
    expect(r.content[0].text).toContain('hi')
  })
  it('spawn_terminal bloqueia em projeto não confiável', async () => {
    const mcp = new McpServer({ name: 't', version: '1' })
    const d = deps({ currentProject: () => '/proj', isTrusted: () => false }); const handlers = registerQueenTools(mcp, d)
    const r = await handlers['spawn_terminal']({ profileId: 'claude' })
    expect(r.isError).toBe(true)
    expect(d.bridge.request).not.toHaveBeenCalled()
  })
  it('spawn_terminal confiável chama bridge', async () => {
    const mcp = new McpServer({ name: 't', version: '1' })
    const d = deps({ currentProject: () => '/proj', isTrusted: () => true }); const handlers = registerQueenTools(mcp, d)
    const r = await handlers['spawn_terminal']({ profileId: 'claude' })
    expect(d.bridge.request).toHaveBeenCalledWith('terminals.spawn', {
      profileId: 'claude', command: undefined, name: undefined, model: undefined, effort: undefined,
    })
    expect(r.isError).toBeFalsy()
  })
  it('project_info reporta path e trust', async () => {
    const mcp = new McpServer({ name: 't', version: '1' })
    const d = deps({ currentProject: () => '/proj', isTrusted: () => false }); const handlers = registerQueenTools(mcp, d)
    const r = await handlers['project_info']({})
    expect(r.isError).toBeFalsy()
    expect(JSON.parse(r.content[0].text)).toMatchObject({ currentProject: '/proj', trusted: false })
  })
  it('list_agents devolve a árvore', () => {
    const mcp = new McpServer({ name: 't', version: '1' })
    const d = deps(); d.agentTree.open({ id: 'r', name: 'r', command: 'x' })
    const handlers = registerQueenTools(mcp, d)
    const r = handlers['list_agents']({})
    expect((r as { content: { text: string }[] }).content[0].text).toContain('"id":"r"')
  })
  it('spawn_sub_agent passa parentId pro bridge', async () => {
    const mcp = new McpServer({ name: 't', version: '1' })
    const d = deps(); const handlers = registerQueenTools(mcp, d)
    await handlers['spawn_sub_agent']({ parentId: 'p1', profileId: 'claude' })
    expect(d.bridge.request).toHaveBeenCalledWith('terminals.spawn', {
      profileId: 'claude', command: undefined, name: undefined, parentId: 'p1', model: undefined, effort: undefined,
    })
  })
  it('await_agent resolve no exit', async () => {
    const mcp = new McpServer({ name: 't', version: '1' })
    const d = deps(); d.agentTree.open({ id: 'a', name: 'a', command: 'x' })
    ;(d.bridge.request as ReturnType<typeof vi.fn>).mockResolvedValue('out')
    const handlers = registerQueenTools(mcp, d)
    const p = handlers['await_agent']({ id: 'a' })
    d.agentTree.markExited('a', 0)
    const r = await p
    expect((r as { content: { text: string }[] }).content[0].text).toContain('"exitCode":0')
  })
  it('create_pin cria e dispara onPinsChanged', async () => {
    const mcp = new McpServer({ name: 't', version: '1' }); const d = deps({ currentProject: () => '/proj' })
    const handlers = registerQueenTools(mcp, d)
    const r = await handlers['create_pin']({ text: 'x' })
    expect((r as { content: { text: string }[] }).content[0].text).toContain('"text":"x"')
    expect(d.onPinsChanged).toHaveBeenCalled()
  })
  it('set_notes/get_notes round-trip', async () => {
    const mcp = new McpServer({ name: 't', version: '1' }); const d = deps({ currentProject: () => '/proj' })
    const handlers = registerQueenTools(mcp, d)
    await handlers['set_notes']({ notes: 'oi' })
    const r = await handlers['get_notes']({})
    expect((r as { content: { text: string }[] }).content[0].text).toBe('oi')
  })

  // --- F6 §4.4 memory_write / memory_read ---

  it('memory_write sem projeto → isError "nenhum projeto aberto"', async () => {
    const mcp = new McpServer({ name: 't', version: '1' }); const d = deps({ currentProject: () => null })
    const handlers = registerQueenTools(mcp, d)
    const r = await handlers['memory_write']({ text: 'x' })
    expect(r.isError).toBe(true)
    expect(r.content[0].text).toMatch(/nenhum projeto aberto/)
  })

  it('memory_write com projeto grava e chama deps.onMemoryChanged', async () => {
    const mcp = new McpServer({ name: 't', version: '1' }); const d = deps({ currentProject: () => '/proj' })
    const handlers = registerQueenTools(mcp, d)
    const r = await handlers['memory_write']({ text: 'deploy é via Coolify', tags: ['deploy'] })
    const body = JSON.parse(r.content[0].text)
    expect(body).toMatchObject({ text: 'deploy é via Coolify', tags: ['deploy'], author: 'agent' })
    expect(d.onMemoryChanged).toHaveBeenCalled()
  })

  it('memory_read devolve o que foi gravado e filtra por query/tags', async () => {
    const mcp = new McpServer({ name: 't', version: '1' }); const d = deps({ currentProject: () => '/proj' })
    const handlers = registerQueenTools(mcp, d)
    await handlers['memory_write']({ text: 'deploy é via Coolify', tags: ['deploy'] })
    await handlers['memory_write']({ text: 'nada a ver com isso' })
    const all = JSON.parse((await handlers['memory_read']({})).content[0].text)
    expect(all).toHaveLength(2)
    const byQuery = JSON.parse((await handlers['memory_read']({ query: 'coolify' })).content[0].text)
    expect(byQuery).toHaveLength(1)
    expect(byQuery[0].text).toBe('deploy é via Coolify')
    const byTags = JSON.parse((await handlers['memory_read']({ tags: ['deploy'] })).content[0].text)
    expect(byTags).toHaveLength(1)
  })

  it('memory_read sem projeto → isError', async () => {
    const mcp = new McpServer({ name: 't', version: '1' }); const d = deps({ currentProject: () => null })
    const handlers = registerQueenTools(mcp, d)
    const r = await handlers['memory_read']({})
    expect(r.isError).toBe(true)
  })

  it('memory_write NÃO exige trust (projeto não confiável ainda grava — igual pins)', async () => {
    const mcp = new McpServer({ name: 't', version: '1' })
    const d = deps({ currentProject: () => '/proj', isTrusted: () => false })
    const handlers = registerQueenTools(mcp, d)
    const r = await handlers['memory_write']({ text: 'x' })
    expect(r.isError).toBeFalsy()
  })

  // --- F2 §4.7 mission/task tools ---

  it('mission_create{useWorktree} bloqueia em workspace não confiável', async () => {
    const add = vi.fn()
    const mcp = new McpServer({ name: 't', version: '1' })
    const d = deps({
      currentProject: () => '/proj',
      isTrusted: () => false,
      worktrees: { add, remove: vi.fn(), list: vi.fn(), prune: vi.fn() } as never,
    })
    const handlers = registerQueenTools(mcp, d)
    const r = await handlers['mission_create']({ name: 'M', useWorktree: true })
    expect(r.isError).toBe(true)
    expect(r.content[0].text).toMatch(/not trusted/i)
    expect(add).not.toHaveBeenCalled()
    expect(d.onMissionsChanged).not.toHaveBeenCalled()
  })

  it('mission_create{useWorktree} confiável chama worktrees.add e persiste', async () => {
    const add = vi.fn().mockResolvedValue({ ok: true, path: '/proj-worktrees/m-abc', branch: 'maestro/m-abc' })
    const mcp = new McpServer({ name: 't', version: '1' })
    const d = deps({
      currentProject: () => '/proj',
      isTrusted: () => true,
      worktrees: { add, remove: vi.fn(), list: vi.fn(), prune: vi.fn() } as never,
    })
    const handlers = registerQueenTools(mcp, d)
    const r = await handlers['mission_create']({ name: 'Fix Auth', useWorktree: true, mode: 'free' })
    expect(r.isError).toBeFalsy()
    expect(add).toHaveBeenCalledOnce()
    expect(add.mock.calls[0][0]).toBe('/proj')
    expect(add.mock.calls[0][1]).toMatchObject({ name: 'Fix Auth' })
    const body = JSON.parse(r.content[0].text)
    expect(body.id).toBeTruthy()
    expect(body.worktreePath).toBe('/proj-worktrees/m-abc')
    expect(d.onMissionsChanged).toHaveBeenCalled()
    expect(d.missions.get('/proj', body.id)?.worktreePath).toBe('/proj-worktrees/m-abc')
  })

  it('mission_create sem worktree não exige trust e não chama worktrees', async () => {
    const add = vi.fn()
    const mcp = new McpServer({ name: 't', version: '1' })
    const d = deps({
      currentProject: () => '/proj',
      isTrusted: () => false,
      worktrees: { add, remove: vi.fn(), list: vi.fn(), prune: vi.fn() } as never,
    })
    const handlers = registerQueenTools(mcp, d)
    const r = await handlers['mission_create']({ name: 'Livre' })
    expect(r.isError).toBeFalsy()
    expect(add).not.toHaveBeenCalled()
    expect(d.onMissionsChanged).toHaveBeenCalled()
  })

  it('mission_create ok → history.logActivity registra criação por agente', async () => {
    const mcp = new McpServer({ name: 't', version: '1' })
    const d = deps({ currentProject: () => '/proj' })
    const handlers = registerQueenTools(mcp, d)
    const r = await handlers['mission_create']({ name: 'Fix Auth' })
    expect(r.isError).toBeFalsy()
    expect(d.history.logActivity).toHaveBeenCalledWith(
      expect.objectContaining({ category: 'mission', level: 'info', message: expect.stringContaining('"Fix Auth" criada por agente') }),
    )
  })

  it('mission_set_status recusa archived', async () => {
    const mcp = new McpServer({ name: 't', version: '1' })
    const d = deps({ currentProject: () => '/proj' })
    const m = d.missions.create('/proj', { name: 'M', mode: 'free', intake: '' })
    const handlers = registerQueenTools(mcp, d)
    const r = await handlers['mission_set_status']({ missionId: m.id, status: 'archived' })
    expect(r.isError).toBe(true)
    expect(r.content[0].text).toMatch(/UI/i)
    expect(d.missions.get('/proj', m.id)?.status).toBe('draft')
    expect(d.onMissionsChanged).not.toHaveBeenCalled()
  })

  it('mission_set_status seta running/gate/done e dispara onMissionsChanged', async () => {
    const mcp = new McpServer({ name: 't', version: '1' })
    const d = deps({ currentProject: () => '/proj' })
    const m = d.missions.create('/proj', { name: 'M', mode: 'free', intake: '' })
    const handlers = registerQueenTools(mcp, d)
    const r = await handlers['mission_set_status']({ missionId: m.id, status: 'gate' })
    expect(r.isError).toBeFalsy()
    expect(d.missions.get('/proj', m.id)?.status).toBe('gate')
    expect(d.onMissionsChanged).toHaveBeenCalled()
  })

  it('task tools sem projeto → isError', async () => {
    const mcp = new McpServer({ name: 't', version: '1' })
    const d = deps({ currentProject: () => null })
    const handlers = registerQueenTools(mcp, d)
    for (const name of ['task_create', 'task_update', 'task_list', 'mission_create', 'mission_set_status'] as const) {
      const r = await handlers[name]({ missionId: 'x', titulo: 't', id: 'x', name: 'n', status: 'running' })
      expect(r.isError, name).toBe(true)
      expect(r.content[0].text).toMatch(/nenhum projeto/i)
    }
  })

  it('task_create/update mutam e disparam onMissionsChanged', async () => {
    const mcp = new McpServer({ name: 't', version: '1' })
    const d = deps({ currentProject: () => '/proj' })
    const m = d.missions.create('/proj', { name: 'M', mode: 'free', intake: '' })
    const handlers = registerQueenTools(mcp, d)

    const created = await handlers['task_create']({ missionId: m.id, titulo: 'fazer X' })
    expect(created.isError).toBeFalsy()
    const task = JSON.parse(created.content[0].text)
    expect(task).toMatchObject({ titulo: 'fazer X', estado: 'todo', autor: 'agente', missionId: m.id })
    expect(d.onMissionsChanged).toHaveBeenCalled()

    ;(d.onMissionsChanged as ReturnType<typeof vi.fn>).mockClear()
    const updated = await handlers['task_update']({ id: task.id, estado: 'doing' })
    expect(updated.isError).toBeFalsy()
    expect(JSON.parse(updated.content[0].text)).toMatchObject({ estado: 'doing' })
    expect(d.onMissionsChanged).toHaveBeenCalled()

    const listed = await handlers['task_list']({ missionId: m.id })
    expect(JSON.parse(listed.content[0].text)).toHaveLength(1)
  })

  it('task_create em missão arquivada → isError', async () => {
    const mcp = new McpServer({ name: 't', version: '1' })
    const d = deps({ currentProject: () => '/proj' })
    const m = d.missions.create('/proj', { name: 'M', mode: 'free', intake: '' })
    d.missions.setStatus('/proj', m.id, 'archived')
    const handlers = registerQueenTools(mcp, d)
    const r = await handlers['task_create']({ missionId: m.id, titulo: 'x' })
    expect(r.isError).toBe(true)
    expect(r.content[0].text).toMatch(/arquivada/i)
  })

  it('task_update inexistente → isError', async () => {
    const mcp = new McpServer({ name: 't', version: '1' })
    const d = deps({ currentProject: () => '/proj' })
    const handlers = registerQueenTools(mcp, d)
    const r = await handlers['task_update']({ id: 'ghost', estado: 'done' })
    expect(r.isError).toBe(true)
    expect(r.content[0].text).toMatch(/task não encontrada/i)
  })

  // --- F3 §4.7 filtro por role + overrides de invocação ---

  it('sem tid registra toolset completo (retrocompat) — sem agent_invoke', () => {
    const mcp = new McpServer({ name: 't', version: '1' })
    const handlers = registerQueenTools(mcp, deps())
    expect(Object.keys(handlers).length).toBe(45)
    expect(handlers['spawn_terminal']).toBeTypeOf('function')
    expect(handlers['task_create']).toBeTypeOf('function')
    expect(handlers['agent_invoke']).toBeUndefined()
  })

  it('orchestrator registra spawn_terminal, mission_*, catalog_install, cron_create e agent_invoke; executor não tem spawn/mission/cron_create', () => {
    const roleOf = vi.fn((id: string) => (id === 'orch' ? 'orchestrator' as const : 'executor' as const))
    const hasTerminal = vi.fn(() => true)
    const paneRole = (id: string) => (id === 'orch' ? 'orchestrator' as const : 'executor' as const)

    const orch = registerQueenTools(new McpServer({ name: 't', version: '1' }), deps({ roleOf, hasTerminal, paneRole }), { terminalId: 'orch' })
    expect(orch['spawn_terminal']).toBeTypeOf('function')
    expect(orch['spawn_sub_agent']).toBeTypeOf('function')
    expect(orch['write_terminal']).toBeTypeOf('function')
    expect(orch['task_create']).toBeTypeOf('function')
    expect(orch['mission_create']).toBeTypeOf('function')
    expect(orch['mission_set_status']).toBeTypeOf('function')
    expect(orch['list_terminals']).toBeTypeOf('function')
    expect(orch['catalog_search']).toBeTypeOf('function')
    expect(orch['catalog_install']).toBeTypeOf('function')
    expect(orch['agent_invoke']).toBeTypeOf('function')
    expect(orch['memory_write']).toBeTypeOf('function')
    expect(orch['memory_read']).toBeTypeOf('function')
    expect(orch['recipe_list']).toBeTypeOf('function')
    expect(orch['recipe_get']).toBeTypeOf('function')
    expect(orch['recipe_save']).toBeTypeOf('function')
    expect(orch['cron_list']).toBeTypeOf('function')
    expect(orch['cron_create']).toBeTypeOf('function')
    expect(orch['cron_delete']).toBeTypeOf('function')
    expect(orch['image_generate']).toBeTypeOf('function')
    expect(orch['video_generate']).toBeTypeOf('function')
    expect(orch['audio_generate']).toBeTypeOf('function')
    expect(orch['media_providers']).toBeTypeOf('function')
    // orchestrator: 45 da matriz (está em todos os grupos) + agent_invoke (fora da matriz) = 46
    expect(Object.keys(orch).length).toBe(46)

    const exec = registerQueenTools(new McpServer({ name: 't', version: '1' }), deps({ roleOf, hasTerminal, paneRole }), { terminalId: 'exec' })
    expect(exec['spawn_terminal']).toBeUndefined()
    expect(exec['spawn_sub_agent']).toBeUndefined()
    expect(exec['kill_terminal']).toBeUndefined()
    expect(exec['write_terminal']).toBeUndefined()
    expect(exec['task_create']).toBeUndefined()
    expect(exec['mission_create']).toBeUndefined()
    expect(exec['mission_set_status']).toBeUndefined()
    expect(exec['agent_invoke']).toBeUndefined()
    expect(exec['cron_create']).toBeUndefined()
    expect(exec['cron_delete']).toBeUndefined()
    expect(exec['list_terminals']).toBeTypeOf('function')
    expect(exec['task_update']).toBeTypeOf('function')
    expect(exec['task_list']).toBeTypeOf('function')
    expect(exec['handoff_submit']).toBeTypeOf('function')
    expect(exec['handoff_list']).toBeTypeOf('function')
    expect(exec['catalog_search']).toBeTypeOf('function')
    expect(exec['catalog_install']).toBeTypeOf('function')
    expect(exec['memory_write']).toBeTypeOf('function')
    expect(exec['memory_read']).toBeTypeOf('function')
    expect(exec['recipe_list']).toBeTypeOf('function')
    expect(exec['recipe_save']).toBeTypeOf('function')
    expect(exec['cron_list']).toBeTypeOf('function')
    expect(exec['image_generate']).toBeTypeOf('function')
    expect(exec['video_generate']).toBeTypeOf('function')
    expect(exec['audio_generate']).toBeTypeOf('function')
    expect(exec['media_providers']).toBeTypeOf('function')
  })

  it('nó vivo sem role → toolset completo (retrocompat, critério 4) — sem agent_invoke', () => {
    const handlers = registerQueenTools(
      new McpServer({ name: 't', version: '1' }),
      deps({ roleOf: () => undefined, hasTerminal: () => true }),
      { terminalId: 'legacy-pane' },
    )
    expect(Object.keys(handlers).length).toBe(45)
    expect(handlers['spawn_terminal']).toBeTypeOf('function')
    expect(handlers['agent_invoke']).toBeUndefined()
  })

  it('tid desconhecido (hasTerminal false) → matriz scout', () => {
    const handlers = registerQueenTools(
      new McpServer({ name: 't', version: '1' }),
      deps({ roleOf: () => undefined, hasTerminal: () => false }),
      { terminalId: 'ghost-tid' },
    )
    // scout: leitura + mensageria + handoff_* + catalog_search; sem spawn/kill/write/create_pin/task_create/task_update/catalog_install
    expect(handlers['list_terminals']).toBeTypeOf('function')
    expect(handlers['read_terminal']).toBeTypeOf('function')
    expect(handlers['send_message']).toBeTypeOf('function')
    expect(handlers['task_list']).toBeTypeOf('function')
    expect(handlers['list_pins']).toBeTypeOf('function')
    expect(handlers['get_notes']).toBeTypeOf('function')
    expect(handlers['handoff_submit']).toBeTypeOf('function')
    expect(handlers['handoff_list']).toBeTypeOf('function')
    expect(handlers['catalog_search']).toBeTypeOf('function')
    expect(handlers['memory_read']).toBeTypeOf('function')
    expect(handlers['recipe_list']).toBeTypeOf('function')
    expect(handlers['recipe_get']).toBeTypeOf('function')
    expect(handlers['cron_list']).toBeTypeOf('function')
    expect(handlers['media_providers']).toBeTypeOf('function')
    expect(handlers['spawn_terminal']).toBeUndefined()
    expect(handlers['write_terminal']).toBeUndefined()
    expect(handlers['create_pin']).toBeUndefined()
    expect(handlers['task_create']).toBeUndefined()
    expect(handlers['task_update']).toBeUndefined()
    expect(handlers['set_notes']).toBeUndefined()
    expect(handlers['catalog_install']).toBeUndefined()
    expect(handlers['memory_write']).toBeUndefined()
    expect(handlers['agent_invoke']).toBeUndefined()
    expect(handlers['recipe_save']).toBeUndefined()
    expect(handlers['cron_create']).toBeUndefined()
    expect(handlers['cron_delete']).toBeUndefined()
    expect(handlers['image_generate']).toBeUndefined()
    expect(handlers['video_generate']).toBeUndefined()
    expect(handlers['audio_generate']).toBeUndefined()
  })

  it('reviewer tem create_pin/append_notes/task_update/catalog_search mas não spawn/set_notes/catalog_install', () => {
    const handlers = registerQueenTools(
      new McpServer({ name: 't', version: '1' }),
      deps({ roleOf: () => 'reviewer', hasTerminal: () => true }),
      { terminalId: 'rev' },
    )
    expect(handlers['create_pin']).toBeTypeOf('function')
    expect(handlers['append_notes']).toBeTypeOf('function')
    expect(handlers['task_update']).toBeTypeOf('function')
    expect(handlers['catalog_search']).toBeTypeOf('function')
    expect(handlers['memory_write']).toBeTypeOf('function')
    expect(handlers['memory_read']).toBeTypeOf('function')
    expect(handlers['spawn_terminal']).toBeUndefined()
    expect(handlers['set_notes']).toBeUndefined()
    expect(handlers['delete_pin']).toBeUndefined()
    expect(handlers['catalog_install']).toBeUndefined()
    expect(handlers['recipe_list']).toBeTypeOf('function')
    expect(handlers['cron_list']).toBeTypeOf('function')
    expect(handlers['media_providers']).toBeTypeOf('function')
    expect(handlers['recipe_save']).toBeUndefined()
    expect(handlers['cron_create']).toBeUndefined()
    expect(handlers['image_generate']).toBeUndefined()
    expect(handlers['video_generate']).toBeUndefined()
    expect(handlers['audio_generate']).toBeUndefined()
  })

  // --- F8 §4.9 recipe_*/cron_* tools ---

  it('recipe_list devolve resumo (id/name/mode/builtin/rosterSize)', async () => {
    const mcp = new McpServer({ name: 't', version: '1' })
    const d = deps({ recipes: { list: () => [{ id: 'r1', name: 'R', mode: 'free', roster: [{ role: 'executor' }], intake: [], gates: [], createdAt: 1, updatedAt: 1 }], get: () => null, save: vi.fn() } })
    const handlers = registerQueenTools(mcp, d)
    const r = await handlers['recipe_list']({})
    expect(JSON.parse(r.content[0].text)).toEqual([{ id: 'r1', name: 'R', mode: 'free', description: undefined, builtin: false, rosterSize: 1 }])
  })

  it('recipe_get inexistente → isError', async () => {
    const mcp = new McpServer({ name: 't', version: '1' })
    const d = deps({ recipes: { list: () => [], get: () => null, save: vi.fn() } })
    const handlers = registerQueenTools(mcp, d)
    const r = await handlers['recipe_get']({ id: 'ghost' })
    expect(r.isError).toBe(true)
  })

  it('recipe_save de builtin → isError; sucesso chama onRecipesChanged', async () => {
    const mcp = new McpServer({ name: 't', version: '1' })
    const save = vi.fn().mockImplementation((input: { id?: string }) => {
      if (input.id === 'builtin-x') throw new Error('receita da casa é somente leitura — duplique para editar')
      return { id: 'new-id' }
    })
    const d = deps({ recipes: { list: () => [], get: () => null, save } })
    const handlers = registerQueenTools(mcp, d)
    const bad = await handlers['recipe_save']({ recipe: { id: 'builtin-x', name: 'X', mode: 'free', roster: [{ role: 'executor' }], intake: [], gates: [] } })
    expect(bad.isError).toBe(true)
    expect(d.onRecipesChanged).not.toHaveBeenCalled()
    const good = await handlers['recipe_save']({ recipe: { name: 'X', mode: 'free', roster: [{ role: 'executor' }], intake: [], gates: [] } })
    expect(good.isError).toBeFalsy()
    expect(JSON.parse(good.content[0].text)).toEqual({ id: 'new-id' })
    expect(d.onRecipesChanged).toHaveBeenCalled()
  })

  it('cron_create sem projeto aberto → noProj', async () => {
    const mcp = new McpServer({ name: 't', version: '1' })
    const d = deps({ currentProject: () => null })
    const handlers = registerQueenTools(mcp, d)
    const r = await handlers['cron_create']({ name: 'x', schedule: '0 7 * * *', recipeId: 'r1' })
    expect(r.isError).toBe(true)
    expect(r.content[0].text).toMatch(/nenhum projeto/i)
  })

  it('cron_create em projeto não confiável → trustErr', async () => {
    const mcp = new McpServer({ name: 't', version: '1' })
    const d = deps({ currentProject: () => '/proj', isTrusted: () => false })
    const handlers = registerQueenTools(mcp, d)
    const r = await handlers['cron_create']({ name: 'x', schedule: '0 7 * * *', recipeId: 'r1' })
    expect(r.isError).toBe(true)
    expect(r.content[0].text).toMatch(/not trusted/i)
  })

  it('cron_create exige recipeId XOR missionInput', async () => {
    const mcp = new McpServer({ name: 't', version: '1' })
    const d = deps({ currentProject: () => '/proj', isTrusted: () => true })
    const handlers = registerQueenTools(mcp, d)
    const neither = await handlers['cron_create']({ name: 'x', schedule: '0 7 * * *' })
    expect(neither.isError).toBe(true)
    const both = await handlers['cron_create']({ name: 'x', schedule: '0 7 * * *', recipeId: 'r1', missionInput: { name: 'M', mode: 'free', intake: '' } })
    expect(both.isError).toBe(true)
  })

  it('cron_create válido chama deps.cron.create e onCronChanged', async () => {
    const mcp = new McpServer({ name: 't', version: '1' })
    const create = vi.fn().mockReturnValue({ id: 'job-1', name: 'x', schedule: '0 7 * * *', enabled: true, projectRoot: '/proj', createdAt: 1, action: { kind: 'recipe', recipeId: 'r1' } })
    const d = deps({ currentProject: () => '/proj', isTrusted: () => true, cron: { create, list: () => [], delete: vi.fn() } })
    const handlers = registerQueenTools(mcp, d)
    const r = await handlers['cron_create']({ name: 'x', schedule: '0 7 * * *', recipeId: 'r1' })
    expect(r.isError).toBeFalsy()
    expect(create).toHaveBeenCalledWith({ name: 'x', schedule: '0 7 * * *', action: { kind: 'recipe', recipeId: 'r1', intakeOverrides: undefined } })
    expect(d.onCronChanged).toHaveBeenCalled()
  })

  it('cron_list devolve deps.cron.list()', async () => {
    const mcp = new McpServer({ name: 't', version: '1' })
    const d = deps({ cron: { create: vi.fn(), list: () => [{ id: 'j1' }] as never, delete: vi.fn() } })
    const handlers = registerQueenTools(mcp, d)
    const r = await handlers['cron_list']({})
    expect(JSON.parse(r.content[0].text)).toEqual([{ id: 'j1' }])
  })

  it('cron_delete inexistente → isError; existente chama onCronChanged', async () => {
    const mcp = new McpServer({ name: 't', version: '1' })
    const del = vi.fn().mockReturnValueOnce(false).mockReturnValueOnce(true)
    const d = deps({ cron: { create: vi.fn(), list: () => [], delete: del } })
    const handlers = registerQueenTools(mcp, d)
    const missing = await handlers['cron_delete']({ id: 'ghost' })
    expect(missing.isError).toBe(true)
    const removed = await handlers['cron_delete']({ id: 'job-1' })
    expect(removed.isError).toBeFalsy()
    expect(d.onCronChanged).toHaveBeenCalled()
  })

  it('spawn_terminal repassa model/effort ao bridge', async () => {
    const mcp = new McpServer({ name: 't', version: '1' })
    const d = deps({ currentProject: () => '/proj', isTrusted: () => true })
    const handlers = registerQueenTools(mcp, d)
    await handlers['spawn_terminal']({ profileId: 'claude', model: 'sonnet', effort: 'low' })
    expect(d.bridge.request).toHaveBeenCalledWith('terminals.spawn', {
      profileId: 'claude',
      command: undefined,
      name: undefined,
      model: 'sonnet',
      effort: 'low',
    })
  })

  it('spawn_sub_agent repassa model/effort ao bridge', async () => {
    const mcp = new McpServer({ name: 't', version: '1' })
    const d = deps()
    const handlers = registerQueenTools(mcp, d)
    await handlers['spawn_sub_agent']({ parentId: 'p1', profileId: 'claude', model: 'opus', effort: 'high' })
    expect(d.bridge.request).toHaveBeenCalledWith('terminals.spawn', {
      profileId: 'claude',
      command: undefined,
      name: undefined,
      parentId: 'p1',
      model: 'opus',
      effort: 'high',
    })
  })

  it('list_profiles enriquece com role/model/effort/skills', async () => {
    const mcp = new McpServer({ name: 't', version: '1' })
    const d = deps({
      effectiveEntries: () => ({
        'reviewer-claude': {
          command: 'claude',
          name: 'Reviewer',
          role: 'reviewer',
          model: 'opus',
          effort: 'high',
          skills: ['code-review'],
        },
      }),
    })
    const handlers = registerQueenTools(mcp, d)
    const r = await handlers['list_profiles']({})
    expect(JSON.parse(r.content[0].text)).toEqual([{
      id: 'reviewer-claude',
      name: 'Reviewer',
      command: 'claude',
      role: 'reviewer',
      model: 'opus',
      effort: 'high',
      skills: ['code-review'],
    }])
  })

  // --- F4 §4.9 agent_invoke / handoff_submit / handoff_list ---

  it('agent_invoke só é registrada p/ sessão orchestrator identificada', () => {
    const orch = registerQueenTools(
      new McpServer({ name: 't', version: '1' }),
      deps({ paneRole: () => 'orchestrator', roleOf: () => 'orchestrator', hasTerminal: () => true }),
      { terminalId: 'orch' },
    )
    expect(orch['agent_invoke']).toBeTypeOf('function')
    // sessão sem identidade de pane (token puro) → nunca vê agent_invoke
    const anon = registerQueenTools(new McpServer({ name: 't', version: '1' }), deps({ paneRole: () => 'orchestrator' }))
    expect(anon['agent_invoke']).toBeUndefined()
  })

  it('agent_invoke: resolve → spawn com parentId → registerInvocation → briefing.inject', async () => {
    const spawn = vi.fn().mockResolvedValue({ id: 'worker-1' })
    const inject = vi.fn()
    const d = deps({
      currentProject: () => '/proj',
      isTrusted: () => true,
      paneRole: () => 'orchestrator',
      bridge: { request: spawn },
      resolveAgent: () => ({ profileId: 'reviewer', agentName: 'reviewer-1' }),
      briefing: { inject } as never,
      missionOf: () => 'm1',
    })
    const handlers = registerQueenTools(new McpServer({ name: 't', version: '1' }), d, { terminalId: 'orch' })
    const r = await handlers['agent_invoke']({ agent: 'reviewer-1', briefing: 'faça X', effort: 'high' })
    expect(r.isError).toBeFalsy()
    expect(JSON.parse(r.content[0].text)).toMatchObject({
      terminalId: 'worker-1',
      subagentId: 'worker-1',
      parentId: 'orch',
      agent: 'reviewer-1',
      relation: 'subagent',
      wait: 'handoff_or_stall_wake',
    })
    expect(spawn).toHaveBeenCalledWith('terminals.spawn', expect.objectContaining({
      profileId: 'reviewer', name: 'reviewer-1', parentId: 'orch', effort: 'high',
    }))
    expect(d.squad.invocationOf('worker-1')).toMatchObject({ orchestratorId: 'orch', agentName: 'reviewer-1', missionId: 'm1' })
    expect(inject).toHaveBeenCalledWith('worker-1', 'faça X', expect.objectContaining({ cwd: '/proj', role: 'worker' }))
  })

  it('agent_invoke: model da invocação é repassado ao spawn (roteamento por complexidade)', async () => {
    const spawn = vi.fn().mockResolvedValue({ id: 'worker-2' })
    const d = deps({
      currentProject: () => '/proj',
      isTrusted: () => true,
      paneRole: () => 'orchestrator',
      bridge: { request: spawn },
      resolveAgent: () => ({ profileId: 'exec', agentName: 'exec-1' }),
      briefing: { inject: vi.fn() } as never,
      missionOf: () => 'm1',
    })
    const handlers = registerQueenTools(new McpServer({ name: 't', version: '1' }), d, { terminalId: 'orch' })
    await handlers['agent_invoke']({ agent: 'exec-1', briefing: 'tarefa simples', model: 'haiku', effort: 'low' })
    expect(spawn).toHaveBeenCalledWith('terminals.spawn', expect.objectContaining({ model: 'haiku', effort: 'low' }))
  })

  // F9 (Config Geral) — settings.orchestratorModel como fallback quando nem a invocação
  // nem o profile do worker especificam um model.
  it('agent_invoke: sem model na invocação nem no profile → usa deps.defaultModel (settings.orchestratorModel)', async () => {
    const spawn = vi.fn().mockResolvedValue({ id: 'worker-3' })
    const d = deps({
      currentProject: () => '/proj',
      isTrusted: () => true,
      paneRole: () => 'orchestrator',
      bridge: { request: spawn },
      resolveAgent: () => ({ profileId: 'exec', agentName: 'exec-1' }),
      briefing: { inject: vi.fn() } as never,
      missionOf: () => 'm1',
      effectiveEntries: () => ({ exec: { command: 'claude' } }), // sem model próprio
      defaultModel: () => 'claude-opus-4',
    })
    const handlers = registerQueenTools(new McpServer({ name: 't', version: '1' }), d, { terminalId: 'orch' })
    await handlers['agent_invoke']({ agent: 'exec-1', briefing: 'tarefa' })
    expect(spawn).toHaveBeenCalledWith('terminals.spawn', expect.objectContaining({ model: 'claude-opus-4' }))
  })

  it('agent_invoke: model explícito da invocação vence o default de settings.orchestratorModel', async () => {
    const spawn = vi.fn().mockResolvedValue({ id: 'worker-4' })
    const d = deps({
      currentProject: () => '/proj',
      isTrusted: () => true,
      paneRole: () => 'orchestrator',
      bridge: { request: spawn },
      resolveAgent: () => ({ profileId: 'exec', agentName: 'exec-1' }),
      briefing: { inject: vi.fn() } as never,
      missionOf: () => 'm1',
      effectiveEntries: () => ({ exec: { command: 'claude' } }),
      defaultModel: () => 'claude-opus-4',
    })
    const handlers = registerQueenTools(new McpServer({ name: 't', version: '1' }), d, { terminalId: 'orch' })
    await handlers['agent_invoke']({ agent: 'exec-1', briefing: 'tarefa', model: 'haiku' })
    expect(spawn).toHaveBeenCalledWith('terminals.spawn', expect.objectContaining({ model: 'haiku' }))
  })

  it('agent_invoke: model próprio do profile do worker vence o default de settings.orchestratorModel', async () => {
    const spawn = vi.fn().mockResolvedValue({ id: 'worker-5' })
    const d = deps({
      currentProject: () => '/proj',
      isTrusted: () => true,
      paneRole: () => 'orchestrator',
      bridge: { request: spawn },
      resolveAgent: () => ({ profileId: 'exec', agentName: 'exec-1' }),
      briefing: { inject: vi.fn() } as never,
      missionOf: () => 'm1',
      effectiveEntries: () => ({ exec: { command: 'claude', model: 'sonnet' } }),
      defaultModel: () => 'claude-opus-4',
    })
    const handlers = registerQueenTools(new McpServer({ name: 't', version: '1' }), d, { terminalId: 'orch' })
    await handlers['agent_invoke']({ agent: 'exec-1', briefing: 'tarefa' })
    expect(spawn).toHaveBeenCalledWith('terminals.spawn', expect.objectContaining({ model: 'sonnet' }))
  })

  it('agent_invoke: sem deps.defaultModel (retrocompat) e sem model algum → model undefined', async () => {
    const spawn = vi.fn().mockResolvedValue({ id: 'worker-6' })
    const d = deps({
      currentProject: () => '/proj',
      isTrusted: () => true,
      paneRole: () => 'orchestrator',
      bridge: { request: spawn },
      resolveAgent: () => ({ profileId: 'exec', agentName: 'exec-1' }),
      briefing: { inject: vi.fn() } as never,
      missionOf: () => 'm1',
      effectiveEntries: () => ({ exec: { command: 'claude' } }),
    })
    const handlers = registerQueenTools(new McpServer({ name: 't', version: '1' }), d, { terminalId: 'orch' })
    await handlers['agent_invoke']({ agent: 'exec-1', briefing: 'tarefa' })
    expect(spawn).toHaveBeenCalledWith('terminals.spawn', expect.objectContaining({ model: undefined }))
  })

  it('agent_invoke: fato relevante (overlap de tokens) entra no briefing injetado', async () => {
    const spawn = vi.fn().mockResolvedValue({ id: 'worker-1' })
    const inject = vi.fn()
    const d = deps({
      currentProject: () => '/proj',
      paneRole: () => 'orchestrator',
      bridge: { request: spawn },
      resolveAgent: () => ({ profileId: 'reviewer', agentName: 'reviewer-1' }),
      briefing: { inject } as never,
    })
    d.memory.write('/proj', { text: 'usar pnpm para instalar dependencias', author: 'user' })
    const handlers = registerQueenTools(new McpServer({ name: 't', version: '1' }), d, { terminalId: 'orch' })
    await handlers['agent_invoke']({ agent: 'reviewer-1', briefing: 'configure o pnpm do projeto' })
    expect(inject).toHaveBeenCalledTimes(1)
    const briefing = inject.mock.calls[0][1] as string
    expect(briefing).toContain('## Memórias do projeto')
    expect(briefing).toContain('usar pnpm para instalar dependencias')
  })

  it('agent_invoke: sem fato relevante → briefing injetado idêntico ao argumento', async () => {
    const spawn = vi.fn().mockResolvedValue({ id: 'worker-1' })
    const inject = vi.fn()
    const d = deps({
      currentProject: () => '/proj',
      paneRole: () => 'orchestrator',
      bridge: { request: spawn },
      resolveAgent: () => ({ profileId: 'reviewer', agentName: 'reviewer-1' }),
      briefing: { inject } as never,
    })
    d.memory.write('/proj', { text: 'fato totalmente não relacionado sobre bananas', author: 'user' })
    const handlers = registerQueenTools(new McpServer({ name: 't', version: '1' }), d, { terminalId: 'orch' })
    await handlers['agent_invoke']({ agent: 'reviewer-1', briefing: 'ajuste o layout do menu' })
    expect(inject).toHaveBeenCalledWith('worker-1', 'ajuste o layout do menu', expect.objectContaining({ cwd: '/proj' }))
  })

  it('agent_invoke: fato com tag "sempre" entra mesmo sem overlap de tokens', async () => {
    const spawn = vi.fn().mockResolvedValue({ id: 'worker-1' })
    const inject = vi.fn()
    const d = deps({
      currentProject: () => '/proj',
      paneRole: () => 'orchestrator',
      bridge: { request: spawn },
      resolveAgent: () => ({ profileId: 'reviewer', agentName: 'reviewer-1' }),
      briefing: { inject } as never,
    })
    d.memory.write('/proj', { text: 'nunca commitar direto na main', tags: ['sempre'], author: 'user' })
    const handlers = registerQueenTools(new McpServer({ name: 't', version: '1' }), d, { terminalId: 'orch' })
    await handlers['agent_invoke']({ agent: 'reviewer-1', briefing: 'ajuste o layout do menu' })
    const briefing = inject.mock.calls[0][1] as string
    expect(briefing).toContain('nunca commitar direto na main')
  })

  it('agent_invoke: agente fora do roster/catálogo → isError', async () => {
    const d = deps({ currentProject: () => '/proj', paneRole: () => 'orchestrator', resolveAgent: () => null })
    const handlers = registerQueenTools(new McpServer({ name: 't', version: '1' }), d, { terminalId: 'orch' })
    const r = await handlers['agent_invoke']({ agent: 'fantasma', briefing: 'x' })
    expect(r.isError).toBe(true)
    expect(r.content[0].text).toMatch(/não está no roster/i)
  })

  // --- F8 (Harness automático) §3.4 ponto 1 — plug em agent_invoke ---

  it('agent_invoke: autoHarness ausente → comportamento idêntico ao de hoje (sem tabela, sem enriquecer briefing)', async () => {
    const spawn = vi.fn().mockResolvedValue({ id: 'worker-h0' })
    const inject = vi.fn()
    const d = deps({
      currentProject: () => '/proj',
      paneRole: () => 'orchestrator',
      bridge: { request: spawn },
      resolveAgent: () => ({ profileId: 'exec', agentName: 'exec-1' }),
      briefing: { inject } as never,
      effectiveEntries: () => ({ exec: { command: 'claude' } }),
    })
    const handlers = registerQueenTools(new McpServer({ name: 't', version: '1' }), d, { terminalId: 'orch' })
    await handlers['agent_invoke']({ agent: 'exec-1', briefing: 'corrigir o bug de login' })
    expect(spawn).toHaveBeenCalledWith('terminals.spawn', expect.objectContaining({ model: undefined, effort: undefined }))
    expect(inject).toHaveBeenCalledWith('worker-h0', 'corrigir o bug de login', expect.objectContaining({ cwd: '/proj' }))
  })

  it('agent_invoke: autoHarness.enabled:false → idêntico ao de hoje', async () => {
    const spawn = vi.fn().mockResolvedValue({ id: 'worker-h1' })
    const d = deps({
      currentProject: () => '/proj',
      paneRole: () => 'orchestrator',
      bridge: { request: spawn },
      resolveAgent: () => ({ profileId: 'exec', agentName: 'exec-1' }),
      briefing: { inject: vi.fn() } as never,
      effectiveEntries: () => ({ exec: { command: 'claude' } }),
      autoHarness: () => ({ enabled: false }),
    })
    const handlers = registerQueenTools(new McpServer({ name: 't', version: '1' }), d, { terminalId: 'orch' })
    await handlers['agent_invoke']({ agent: 'exec-1', briefing: 'corrigir o bug de login' })
    expect(spawn).toHaveBeenCalledWith('terminals.spawn', expect.objectContaining({ model: undefined, effort: undefined }))
  })

  it('agent_invoke: autoHarness ligado, sem model/effort na invocação nem no profile → resolve pela tabela+classificação', async () => {
    const spawn = vi.fn().mockResolvedValue({ id: 'worker-h2' })
    const d = deps({
      currentProject: () => '/proj',
      paneRole: () => 'orchestrator',
      bridge: { request: spawn },
      resolveAgent: () => ({ profileId: 'exec', agentName: 'exec-1' }),
      briefing: { inject: vi.fn() } as never,
      effectiveEntries: () => ({ exec: { command: 'claude' } }),
      autoHarness: () => ({ enabled: true, modelTiers: { claude: { barato: 'haiku' } } }),
    })
    const handlers = registerQueenTools(new McpServer({ name: 't', version: '1' }), d, { terminalId: 'orch' })
    // "documentar" casa docs (verbo raiz "document") → tier barato no builtin
    await handlers['agent_invoke']({ agent: 'exec-1', briefing: 'Documentar o endpoint novo no README.md' })
    expect(spawn).toHaveBeenCalledWith('terminals.spawn', expect.objectContaining({ model: 'haiku' }))
    const call = spawn.mock.calls[0][1] as { effort?: string }
    expect(call.effort).toBeDefined()
  })

  it('agent_invoke: model/effort explícitos da invocação vencem a tabela mesmo com autoHarness ligado', async () => {
    const spawn = vi.fn().mockResolvedValue({ id: 'worker-h3' })
    const d = deps({
      currentProject: () => '/proj',
      paneRole: () => 'orchestrator',
      bridge: { request: spawn },
      resolveAgent: () => ({ profileId: 'exec', agentName: 'exec-1' }),
      briefing: { inject: vi.fn() } as never,
      effectiveEntries: () => ({ exec: { command: 'claude' } }),
      autoHarness: () => ({ enabled: true, modelTiers: { claude: { barato: 'haiku' } } }),
    })
    const handlers = registerQueenTools(new McpServer({ name: 't', version: '1' }), d, { terminalId: 'orch' })
    await handlers['agent_invoke']({ agent: 'exec-1', briefing: 'Documentar o endpoint novo', model: 'opus-explicito', effort: 'xhigh' })
    expect(spawn).toHaveBeenCalledWith('terminals.spawn', expect.objectContaining({ model: 'opus-explicito', effort: 'xhigh' }))
  })

  it('agent_invoke: model/effort do profile vencem a tabela (precedência roster > tabela)', async () => {
    const spawn = vi.fn().mockResolvedValue({ id: 'worker-h4' })
    const d = deps({
      currentProject: () => '/proj',
      paneRole: () => 'orchestrator',
      bridge: { request: spawn },
      resolveAgent: () => ({ profileId: 'exec', agentName: 'exec-1' }),
      briefing: { inject: vi.fn() } as never,
      effectiveEntries: () => ({ exec: { command: 'claude', model: 'sonnet-do-profile', effort: 'medium' } }),
      autoHarness: () => ({ enabled: true, modelTiers: { claude: { barato: 'haiku' } } }),
    })
    const handlers = registerQueenTools(new McpServer({ name: 't', version: '1' }), d, { terminalId: 'orch' })
    await handlers['agent_invoke']({ agent: 'exec-1', briefing: 'Documentar o endpoint novo' })
    expect(spawn).toHaveBeenCalledWith('terminals.spawn', expect.objectContaining({ model: 'sonnet-do-profile', effort: 'medium' }))
  })

  it('agent_invoke: taskType explícito na invocação vence a heurística do texto do briefing', async () => {
    const spawn = vi.fn().mockResolvedValue({ id: 'worker-h5' })
    const d = deps({
      currentProject: () => '/proj',
      paneRole: () => 'orchestrator',
      bridge: { request: spawn },
      resolveAgent: () => ({ profileId: 'exec', agentName: 'exec-1' }),
      briefing: { inject: vi.fn() } as never,
      effectiveEntries: () => ({ exec: { command: 'claude' } }),
      // sem modelTiers configurado → tierModel devolve undefined, mas ainda cai no
      // defaultModel abaixo; o que importa aqui é a CLASSIFICAÇÃO usada, não o model final.
      autoHarness: () => ({ enabled: true }),
    })
    const handlers = registerQueenTools(new McpServer({ name: 't', version: '1' }), d, { terminalId: 'orch' })
    // texto do briefing casaria com "investigate" (pergunta), mas taskType explícito manda em "docs"
    await handlers['agent_invoke']({ agent: 'exec-1', briefing: 'Por que isso está lento?', taskType: 'docs', complexity: 'trivial' })
    const inject = d.briefing.inject as unknown as ReturnType<typeof vi.fn>
    // effort resolvido deve respeitar o piso/teto de docs (minimal..medium) em complexidade trivial → minimal
    expect(spawn).toHaveBeenCalledWith('terminals.spawn', expect.objectContaining({ effort: 'minimal' }))
    void inject
  })

  it('agent_invoke: sem model/effort e sem classificação (type null) → cai no defaultModel como hoje', async () => {
    const spawn = vi.fn().mockResolvedValue({ id: 'worker-h6' })
    const d = deps({
      currentProject: () => '/proj',
      paneRole: () => 'orchestrator',
      bridge: { request: spawn },
      resolveAgent: () => ({ profileId: 'exec', agentName: 'exec-1' }),
      briefing: { inject: vi.fn() } as never,
      effectiveEntries: () => ({ exec: { command: 'claude' } }),
      autoHarness: () => ({ enabled: true }),
      defaultModel: () => 'claude-opus-4',
    })
    const handlers = registerQueenTools(new McpServer({ name: 't', version: '1' }), d, { terminalId: 'orch' })
    await handlers['agent_invoke']({ agent: 'exec-1', briefing: 'oi tudo bem' })
    expect(spawn).toHaveBeenCalledWith('terminals.spawn', expect.objectContaining({ model: 'claude-opus-4', effort: undefined }))
  })

  it('agent_invoke: briefing pelado (sem markdown) vira estruturado via buildBriefing quando autoHarness está ligado', async () => {
    const spawn = vi.fn().mockResolvedValue({ id: 'worker-h7' })
    const inject = vi.fn()
    const d = deps({
      currentProject: () => '/proj',
      paneRole: () => 'orchestrator',
      bridge: { request: spawn },
      resolveAgent: () => ({ profileId: 'exec', agentName: 'exec-1' }),
      briefing: { inject } as never,
      effectiveEntries: () => ({ exec: { command: 'claude' } }),
      autoHarness: () => ({ enabled: true }),
    })
    const handlers = registerQueenTools(new McpServer({ name: 't', version: '1' }), d, { terminalId: 'orch' })
    await handlers['agent_invoke']({ agent: 'exec-1', briefing: 'Corrigir o bug do checkout que trava no Safari' })
    const injected = inject.mock.calls[0][1] as string
    expect(injected).toContain('## Objetivo')
    expect(injected).toContain('Corrigir o bug do checkout que trava no Safari')
  })

  it('agent_invoke: briefing já estruturado (com cabeçalho ##) não é reescrito', async () => {
    const spawn = vi.fn().mockResolvedValue({ id: 'worker-h8' })
    const inject = vi.fn()
    const original = '## Objetivo\ncorrigir o botão\n\n## Verificação\n`npm test`'
    const d = deps({
      currentProject: () => '/proj',
      paneRole: () => 'orchestrator',
      bridge: { request: spawn },
      resolveAgent: () => ({ profileId: 'exec', agentName: 'exec-1' }),
      briefing: { inject } as never,
      effectiveEntries: () => ({ exec: { command: 'claude' } }),
      autoHarness: () => ({ enabled: true }),
    })
    const handlers = registerQueenTools(new McpServer({ name: 't', version: '1' }), d, { terminalId: 'orch' })
    await handlers['agent_invoke']({ agent: 'exec-1', briefing: original })
    expect(inject).toHaveBeenCalledWith('worker-h8', original, expect.objectContaining({ cwd: '/proj' }))
  })

  it('agent_invoke: override do usuário (settings.harnessOverride) muda o tier consultado pela tabela', async () => {
    const spawn = vi.fn().mockResolvedValue({ id: 'worker-h9' })
    const d = deps({
      currentProject: () => '/proj',
      paneRole: () => 'orchestrator',
      bridge: { request: spawn },
      resolveAgent: () => ({ profileId: 'exec', agentName: 'exec-1' }),
      briefing: { inject: vi.fn() } as never,
      effectiveEntries: () => ({ exec: { command: 'claude' } }),
      autoHarness: () => ({
        enabled: true,
        modelTiers: { claude: { forte: 'opus-tier' } },
        override: { docs: { tier: 'forte' } },
      }),
    })
    const handlers = registerQueenTools(new McpServer({ name: 't', version: '1' }), d, { terminalId: 'orch' })
    await handlers['agent_invoke']({ agent: 'exec-1', briefing: 'Documentar o novo endpoint no README.md' })
    expect(spawn).toHaveBeenCalledWith('terminals.spawn', expect.objectContaining({ model: 'opus-tier' }))
  })

  it('handoff_submit inválido → refação campo a campo, nada persistido, sem wake', async () => {
    const write = vi.fn()
    const d = deps({ currentProject: () => '/proj', wake: new WakeWriter({ write, isRunning: () => true }) })
    d.agentTree.open({ id: 'w', name: 'w', command: 'x', parentId: 'orch' })
    const handlers = registerQueenTools(new McpServer({ name: 't', version: '1' }), d, { terminalId: 'w' })
    const r = await handlers['handoff_submit']({ status: 'done', summary: 'curto', artifacts: [] })
    expect(r.isError).toBe(true)
    expect(r.content[0].text).toMatch(/entrega recusada — refaça/)
    expect(r.content[0].text).toMatch(/summary:/)
    expect(r.content[0].text).toMatch(/artifacts:/)
    expect(d.handoffs.list()).toHaveLength(0)
    expect(write).not.toHaveBeenCalled()
    expect(d.onHandoffsChanged).not.toHaveBeenCalled()
  })

  it('handoff_submit válido → persiste, wake no orquestrador (após quietMs), scheduleClose, from da sessão', async () => {
    vi.useFakeTimers()
    try {
      const write = vi.fn()
      const d = deps({
        currentProject: () => '/proj',
        // quietMs baixo p/ o teste avançar sem esperar 900ms reais no wall-clock do suite
        wake: new WakeWriter({ write, isRunning: () => true, quietMs: 50, maxWaitMs: 5000 }),
      })
      d.agentTree.open({ id: 'orch', name: 'Maestro', command: 'claude', role: 'orchestrator' })
      d.agentTree.open({ id: 'w', name: 'reviewer-1', command: 'claude', parentId: 'orch' })
      const scheduleClose = vi.spyOn(d.squad, 'scheduleClose')
      const handlers = registerQueenTools(new McpServer({ name: 't', version: '1' }), d, { terminalId: 'w' })
      const r = await handlers['handoff_submit']({
        from: 'forjado',
        status: 'done',
        summary: 'implementei o fluxo de login inteiro com testes',
        artifacts: [{ path: 'src/auth.ts', description: 'login' }],
      })
      expect(r.isError).toBeFalsy()
      const body = JSON.parse(r.content[0].text)
      expect(body).toMatchObject({ accepted: true, paneClosesInMs: 30000 })
      const list = d.handoffs.list()
      expect(list).toHaveLength(1)
      expect(list[0].from).toEqual({ terminalId: 'w', agentName: 'reviewer-1' })
      expect(list[0].to).toBe('orch')
      // wake é deferred: só após quietMs (orquestrador idle)
      expect(write).not.toHaveBeenCalled()
      vi.advanceTimersByTime(50)
      expect(write).toHaveBeenCalledWith(
        'orch',
        expect.stringMatching(/\[maestro\] HANDOFF .+ de "reviewer-1" \(done\).*Aja AGORA/),
      )
      expect(scheduleClose).toHaveBeenCalledWith('w')
      expect(d.onHandoffsChanged).toHaveBeenCalled()
    } finally {
      vi.useRealTimers()
    }
  })

  it('handoff_submit keepPane:true → não agenda fechamento, paneClosesInMs null', async () => {
    const d = deps({ currentProject: () => '/proj', wake: new WakeWriter({ write: vi.fn(), isRunning: () => true }) })
    d.agentTree.open({ id: 'w', name: 'w', command: 'x', parentId: 'orch' })
    const scheduleClose = vi.spyOn(d.squad, 'scheduleClose')
    const handlers = registerQueenTools(new McpServer({ name: 't', version: '1' }), d, { terminalId: 'w' })
    const r = await handlers['handoff_submit']({
      status: 'partial', summary: 'entrega parcial com detalhes suficientes',
      artifacts: [{ description: 'nota' }], keepPane: true,
    })
    expect(JSON.parse(r.content[0].text).paneClosesInMs).toBeNull()
    expect(scheduleClose).not.toHaveBeenCalled()
  })

  it('handoff_submit sem sessão de pane → isError pedindo token por-pane', async () => {
    const d = deps({ currentProject: () => '/proj' })
    const handlers = registerQueenTools(new McpServer({ name: 't', version: '1' }), d)
    const r = await handlers['handoff_submit']({ status: 'done', summary: 'x'.repeat(25), artifacts: [{ description: 'y' }] })
    expect(r.isError).toBe(true)
    expect(r.content[0].text).toMatch(/token por-pane/)
  })

  it('handoff_submit sem invocação e sem pai → isError', async () => {
    const d = deps({ currentProject: () => '/proj' })
    d.agentTree.open({ id: 'lonely', name: 'lonely', command: 'x' }) // sem parentId
    const handlers = registerQueenTools(new McpServer({ name: 't', version: '1' }), d, { terminalId: 'lonely' })
    const r = await handlers['handoff_submit']({ status: 'done', summary: 'x'.repeat(25), artifacts: [{ description: 'y' }] })
    expect(r.isError).toBe(true)
    expect(r.content[0].text).toMatch(/nenhum orquestrador/)
  })

  // --- F5 §4.11 catalog_search / catalog_install ---

  it('catalog_search chama deps.catalog.search e devolve os itens', async () => {
    const search = vi.fn().mockResolvedValue([{ id: 'git-worktrees', name: 'Git Worktrees' }])
    const mcp = new McpServer({ name: 't', version: '1' })
    const d = deps({ catalog: { search, install: vi.fn() } })
    const handlers = registerQueenTools(mcp, d)
    const r = await handlers['catalog_search']({ query: 'git', cli: 'claude' })
    expect(search).toHaveBeenCalledWith('git', 'claude')
    expect(JSON.parse(r.content[0].text)).toEqual([{ id: 'git-worktrees', name: 'Git Worktrees' }])
  })

  it('catalog_install bloqueia em projeto não confiável', async () => {
    const install = vi.fn()
    const mcp = new McpServer({ name: 't', version: '1' })
    const d = deps({ currentProject: () => '/proj', isTrusted: () => false, catalog: { search: vi.fn(), install } })
    const handlers = registerQueenTools(mcp, d)
    const r = await handlers['catalog_install']({ id: 'git-worktrees' })
    expect(r.isError).toBe(true)
    expect(install).not.toHaveBeenCalled()
  })

  it('catalog_install confiável chama deps.catalog.install com cli default claude', async () => {
    const install = vi.fn().mockResolvedValue({ path: '/skills/git-worktrees' })
    const mcp = new McpServer({ name: 't', version: '1' })
    const d = deps({ currentProject: () => '/proj', isTrusted: () => true, catalog: { search: vi.fn(), install } })
    const handlers = registerQueenTools(mcp, d)
    const r = await handlers['catalog_install']({ id: 'git-worktrees' })
    expect(install).toHaveBeenCalledWith('git-worktrees', 'claude')
    expect(r.isError).toBeFalsy()
    expect(JSON.parse(r.content[0].text)).toEqual({ path: '/skills/git-worktrees' })
  })

  it('catalog_install repassa o cli explícito', async () => {
    const install = vi.fn().mockResolvedValue({ path: '/x' })
    const mcp = new McpServer({ name: 't', version: '1' })
    const d = deps({ currentProject: () => '/proj', isTrusted: () => true, catalog: { search: vi.fn(), install } })
    const handlers = registerQueenTools(mcp, d)
    await handlers['catalog_install']({ id: 'foo', cli: 'codex' })
    expect(install).toHaveBeenCalledWith('foo', 'codex')
  })

  it('handoff_list retorna as entregas do projeto (MRU)', async () => {
    const d = deps({ currentProject: () => '/proj', wake: new WakeWriter({ write: vi.fn(), isRunning: () => true }) })
    d.agentTree.open({ id: 'w', name: 'w', command: 'x', parentId: 'orch' })
    const handlers = registerQueenTools(new McpServer({ name: 't', version: '1' }), d, { terminalId: 'w' })
    await handlers['handoff_submit']({ status: 'done', summary: 'entrega numero um com texto suficiente', artifacts: [{ description: 'a' }], keepPane: true })
    const list = registerQueenTools(new McpServer({ name: 't', version: '1' }), d, { terminalId: 'w' })['handoff_list']({})
    const body = JSON.parse((await list).content[0].text)
    expect(body).toHaveLength(1)
    expect(body[0].summary).toMatch(/entrega numero um/)
  })

  // --- Mídia — image_generate/video_generate/audio_generate/media_providers ---

  describe('mídia', () => {
    let tmpRoot: string
    let fetchSpy: ReturnType<typeof vi.spyOn>

    beforeEach(() => { tmpRoot = mkdtempSync(join(tmpdir(), 'maestro-media-')) })
    afterEach(() => {
      fetchSpy?.mockRestore()
      rmSync(tmpRoot, { recursive: true, force: true })
    })

    function generatedFiles(): string[] {
      const dir = join(tmpRoot, 'assets', 'generated')
      return existsSync(dir) ? readdirSync(dir) : []
    }

    it('image_generate sem projeto aberto → isError "nenhum projeto aberto"', async () => {
      const d = deps({ currentProject: () => null })
      const handlers = registerQueenTools(new McpServer({ name: 't', version: '1' }), d)
      const r = await handlers['image_generate']({ prompt: 'um gato' })
      expect(r.isError).toBe(true)
      expect(r.content[0].text).toMatch(/nenhum projeto aberto/)
    })

    it('image_generate sem provider habilitado → isError', async () => {
      const d = deps({ currentProject: () => tmpRoot, media: { list: () => [], isReady: () => false, reveal: () => null, defaultFor: () => null } })
      const handlers = registerQueenTools(new McpServer({ name: 't', version: '1' }), d)
      const r = await handlers['image_generate']({ prompt: 'um gato' })
      expect(r.isError).toBe(true)
      expect(r.content[0].text).toMatch(/nenhum provider de image habilitado/)
    })

    it('image_generate com provider explícito sem key → isError "sem key configurada para imageGoogle"', async () => {
      const d = deps({
        currentProject: () => tmpRoot,
        media: {
          list: () => [{ id: 'imageGoogle', modality: 'image', label: 'Google', tool: 'image_generate', enabled: true, hasKey: false }],
          isReady: () => false,
          reveal: () => null,
          defaultFor: () => null,
        },
      })
      const handlers = registerQueenTools(new McpServer({ name: 't', version: '1' }), d)
      const r = await handlers['image_generate']({ prompt: 'um gato', provider: 'imageGoogle' })
      expect(r.isError).toBe(true)
      expect(r.content[0].text).toBe('sem key configurada para imageGoogle')
    })

    it('image_generate com provider de outra modalidade → isError', async () => {
      const d = deps({
        currentProject: () => tmpRoot,
        media: {
          list: () => [{ id: 'videoReplicate', modality: 'video', label: 'Replicate', tool: 'video_generate', enabled: true, hasKey: true }],
          isReady: () => true,
          reveal: () => 'key',
          defaultFor: () => null,
        },
      })
      const handlers = registerQueenTools(new McpServer({ name: 't', version: '1' }), d)
      const r = await handlers['image_generate']({ prompt: 'um gato', provider: 'videoReplicate' })
      expect(r.isError).toBe(true)
      expect(r.content[0].text).toMatch(/inválido para geração de image/)
    })

    it('image_generate com fetch mockado grava o arquivo e retorna o path', async () => {
      const b64 = Buffer.from('fake-png-bytes').toString('base64')
      fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue({
        ok: true,
        json: async () => ({ candidates: [{ content: { parts: [{ inlineData: { data: b64 } }] } }] }),
      } as Response)
      const d = deps({
        currentProject: () => tmpRoot,
        media: {
          list: () => [{ id: 'imageGoogle', modality: 'image', label: 'Google', tool: 'image_generate', enabled: true, hasKey: true }],
          isReady: () => true,
          reveal: () => 'fake-key',
          defaultFor: (m) => (m === 'image' ? 'imageGoogle' : null),
        },
      })
      const handlers = registerQueenTools(new McpServer({ name: 't', version: '1' }), d)
      const r = await handlers['image_generate']({ prompt: 'um gato' })
      expect(r.isError).toBeFalsy()
      const body = JSON.parse(r.content[0].text)
      expect(body.path).toContain(join('assets', 'generated'))
      expect(existsSync(body.path)).toBe(true)
      expect(generatedFiles().length).toBe(1)
    })

    it('audio_generate com fetch mockado grava o arquivo mp3', async () => {
      fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue({
        ok: true,
        arrayBuffer: async () => new TextEncoder().encode('fake-mp3-bytes').buffer,
      } as Response)
      const d = deps({
        currentProject: () => tmpRoot,
        media: {
          list: () => [{ id: 'audioElevenlabs', modality: 'audio', label: 'ElevenLabs', tool: 'audio_generate', enabled: true, hasKey: true }],
          isReady: () => true,
          reveal: () => 'fake-key',
          defaultFor: (m) => (m === 'audio' ? 'audioElevenlabs' : null),
        },
      })
      const handlers = registerQueenTools(new McpServer({ name: 't', version: '1' }), d)
      const r = await handlers['audio_generate']({ text: 'olá mundo' })
      expect(r.isError).toBeFalsy()
      const body = JSON.parse(r.content[0].text)
      expect(existsSync(body.path)).toBe(true)
      expect(body.path.endsWith('.mp3')).toBe(true)
    })

    it('audio_generate sem key → isError', async () => {
      const d = deps({
        currentProject: () => tmpRoot,
        media: {
          list: () => [{ id: 'audioElevenlabs', modality: 'audio', label: 'ElevenLabs', tool: 'audio_generate', enabled: false, hasKey: false }],
          isReady: () => false,
          reveal: () => null,
          defaultFor: () => null,
        },
      })
      const handlers = registerQueenTools(new McpServer({ name: 't', version: '1' }), d)
      const r = await handlers['audio_generate']({ text: 'olá' })
      expect(r.isError).toBe(true)
      expect(r.content[0].text).toMatch(/nenhum provider de audio habilitado/)
    })

    it('video_generate com fetch mockado (Replicate síncrono) grava o arquivo mp4', async () => {
      fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url: unknown) => {
        const u = String(url)
        if (u.includes('/models/bytedance/seedance-1-lite/predictions')) {
          return { ok: true, json: async () => ({ status: 'succeeded', output: 'https://cdn.example/vid.mp4' }) } as Response
        }
        return { ok: true, arrayBuffer: async () => new TextEncoder().encode('fake-mp4-bytes').buffer } as Response
      })
      const d = deps({
        currentProject: () => tmpRoot,
        media: {
          list: () => [{ id: 'videoReplicate', modality: 'video', label: 'Replicate', tool: 'video_generate', enabled: true, hasKey: true }],
          isReady: () => true,
          reveal: () => 'fake-key',
          defaultFor: (m) => (m === 'video' ? 'videoReplicate' : null),
        },
      })
      const handlers = registerQueenTools(new McpServer({ name: 't', version: '1' }), d)
      const r = await handlers['video_generate']({ prompt: 'um carro voando' })
      expect(r.isError).toBeFalsy()
      const body = JSON.parse(r.content[0].text)
      expect(existsSync(body.path)).toBe(true)
      expect(body.path.endsWith('.mp4')).toBe(true)
    })

    it('video_generate repassa o model explícito pro path do Replicate', async () => {
      let calledUrl = ''
      fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url: unknown) => {
        const u = String(url)
        if (u.includes('/predictions')) {
          calledUrl = u
          return { ok: true, json: async () => ({ status: 'succeeded', output: 'https://cdn.example/vid-model.mp4' }) } as Response
        }
        return { ok: true, arrayBuffer: async () => new TextEncoder().encode('fake-mp4-bytes').buffer } as Response
      })
      const d = deps({
        currentProject: () => tmpRoot,
        media: {
          list: () => [{ id: 'videoReplicate', modality: 'video', label: 'Replicate', tool: 'video_generate', enabled: true, hasKey: true }],
          isReady: () => true,
          reveal: () => 'fake-key',
          defaultFor: (m) => (m === 'video' ? 'videoReplicate' : null),
        },
      })
      const handlers = registerQueenTools(new McpServer({ name: 't', version: '1' }), d)
      const r = await handlers['video_generate']({ prompt: 'x', model: 'kling-v2.1' })
      expect(r.isError).toBeFalsy()
      expect(calledUrl).toBe('https://api.replicate.com/v1/models/kwaivgi/kling-v2.1/predictions')
    })

    it('audio_generate repassa o voice_id explícito pro path do ElevenLabs', async () => {
      let calledUrl = ''
      fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url: unknown) => {
        calledUrl = String(url)
        return { ok: true, arrayBuffer: async () => new TextEncoder().encode('fake-mp3-bytes').buffer } as Response
      })
      const d = deps({
        currentProject: () => tmpRoot,
        media: {
          list: () => [{ id: 'audioElevenlabs', modality: 'audio', label: 'ElevenLabs', tool: 'audio_generate', enabled: true, hasKey: true }],
          isReady: () => true,
          reveal: () => 'fake-key',
          defaultFor: (m) => (m === 'audio' ? 'audioElevenlabs' : null),
        },
      })
      const handlers = registerQueenTools(new McpServer({ name: 't', version: '1' }), d)
      const r = await handlers['audio_generate']({ text: 'olá', voice_id: 'CustomVoiceId123' })
      expect(r.isError).toBeFalsy()
      expect(calledUrl).toBe('https://api.elevenlabs.io/v1/text-to-speech/CustomVoiceId123')
    })

    it('media_providers lista os providers (id/modality/tool/enabled/hasKey), sem a key', async () => {
      const list = [
        { id: 'imageGoogle', modality: 'image', label: 'Google', tool: 'image_generate', enabled: true, hasKey: true },
        { id: 'audioElevenlabs', modality: 'audio', label: 'ElevenLabs', tool: 'audio_generate', enabled: false, hasKey: false },
      ]
      const d = deps({ media: { list: () => list as never, isReady: () => false, reveal: () => null, defaultFor: () => null } })
      const handlers = registerQueenTools(new McpServer({ name: 't', version: '1' }), d)
      const r = await handlers['media_providers']({})
      expect(r.isError).toBeFalsy()
      expect(JSON.parse(r.content[0].text)).toEqual([
        { id: 'imageGoogle', modality: 'image', tool: 'image_generate', enabled: true, hasKey: true },
        { id: 'audioElevenlabs', modality: 'audio', tool: 'audio_generate', enabled: false, hasKey: false },
      ])
    })
  })
})
