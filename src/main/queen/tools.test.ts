import { describe, it, expect, vi, beforeEach } from 'vitest'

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
import { MissionStore } from '../missions/missionStore'

beforeEach(() => {
  // PinsStore e MissionStore compartilham o mock e a chave byProject — limpa entre testes.
  for (const k of Object.keys(data)) delete data[k]
  mockStore.set.mockClear()
})

function deps(over: Partial<Parameters<typeof registerQueenTools>[1]> = {}) {
  return {
    discussionRunner: { start: vi.fn().mockResolvedValue({ id: 'd1' }) },
    discussionStore: { list: () => [], get: () => null },
    effectiveEntries: () => ({ claude: { command: 'claude' } }),
    currentProject: () => null,
    isTrusted: () => true,
    mailbox: new Mailbox(() => 'm1', () => 1),
    bridge: { request: vi.fn().mockResolvedValue([{ id: 't1' }]) },
    notify: vi.fn(),
    agentTree: new AgentTree(() => 1),
    pins: new PinsStore(),
    onPinsChanged: vi.fn(),
    missions: new MissionStore(),
    worktrees: { add: vi.fn(), remove: vi.fn(), list: vi.fn(), prune: vi.fn() },
    onMissionsChanged: vi.fn(),
    ...over,
  } as Parameters<typeof registerQueenTools>[1]
}

// helper: find a registered tool's handler via the McpServer internal registry by calling listTools through a connected client is heavy;
// instead registerQueenTools returns a map of name->handler for direct unit testing.
describe('registerQueenTools', () => {
  it('registra as 29 tools e devolve o mapa de handlers', () => {
    const mcp = new McpServer({ name: 't', version: '1' })
    const handlers = registerQueenTools(mcp, deps())
    expect(Object.keys(handlers).length).toBe(29)
    expect(handlers['notify']).toBeTypeOf('function')
    expect(handlers['mission_create']).toBeTypeOf('function')
    expect(handlers['task_list']).toBeTypeOf('function')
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
    expect(d.bridge.request).toHaveBeenCalledWith('terminals.spawn', { profileId: 'claude', command: undefined, name: undefined })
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
    expect(d.bridge.request).toHaveBeenCalledWith('terminals.spawn', { profileId: 'claude', command: undefined, name: undefined, parentId: 'p1' })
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
})
