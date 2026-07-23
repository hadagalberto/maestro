import { describe, it, expect, vi, beforeEach } from 'vitest'
import { resolveHarness, toolsForRole, matrixToolNames, ROLE_TOOL_MATRIX } from './agents'
import type { AgentRole } from './types'

// ── toolsForRole ────────────────────────────────────────────────────────────

describe('toolsForRole', () => {
  it('undefined → null (sem filtro / retrocompat)', () => {
    expect(toolsForRole(undefined)).toBeNull()
  })

  it('orchestrator tem spawn/kill/write, task_create e mission_*', () => {
    const t = toolsForRole('orchestrator')!
    expect(t.has('spawn_terminal')).toBe(true)
    expect(t.has('spawn_sub_agent')).toBe(true)
    expect(t.has('kill_terminal')).toBe(true)
    expect(t.has('write_terminal')).toBe(true)
    expect(t.has('start_discussion')).toBe(true)
    expect(t.has('task_create')).toBe(true)
    expect(t.has('mission_create')).toBe(true)
    expect(t.has('mission_set_status')).toBe(true)
    expect(t.has('list_terminals')).toBe(true)
  })

  it('executor NÃO tem spawn/kill/write/task_create/mission_*; TEM task_update e pins leves', () => {
    const t = toolsForRole('executor')!
    expect(t.has('spawn_terminal')).toBe(false)
    expect(t.has('kill_terminal')).toBe(false)
    expect(t.has('write_terminal')).toBe(false)
    expect(t.has('task_create')).toBe(false)
    expect(t.has('mission_create')).toBe(false)
    expect(t.has('mission_set_status')).toBe(false)
    expect(t.has('task_update')).toBe(true)
    expect(t.has('create_pin')).toBe(true)
    expect(t.has('update_pin')).toBe(true)
    expect(t.has('list_terminals')).toBe(true)
    expect(t.has('memory_write')).toBe(true)
    expect(t.has('memory_read')).toBe(true)
  })

  it('scout é read-only + mensageria (sem pins mutáveis, sem task_update)', () => {
    const t = toolsForRole('scout')!
    expect(t.has('list_terminals')).toBe(true)
    expect(t.has('read_terminal')).toBe(true)
    expect(t.has('send_message')).toBe(true)
    expect(t.has('read_inbox')).toBe(true)
    expect(t.has('list_pins')).toBe(true)
    expect(t.has('get_notes')).toBe(true)
    expect(t.has('task_list')).toBe(true)
    expect(t.has('create_pin')).toBe(false)
    expect(t.has('set_pin_done')).toBe(false)
    expect(t.has('update_pin')).toBe(false)
    expect(t.has('delete_pin')).toBe(false)
    expect(t.has('set_notes')).toBe(false)
    expect(t.has('append_notes')).toBe(false)
    expect(t.has('task_update')).toBe(false)
    expect(t.has('spawn_terminal')).toBe(false)
    expect(t.has('memory_read')).toBe(true)
    expect(t.has('memory_write')).toBe(false)
  })

  it('reviewer = scout + anotar veredito (pin leve, append_notes, task_update)', () => {
    const t = toolsForRole('reviewer')!
    expect(t.has('list_terminals')).toBe(true)
    expect(t.has('create_pin')).toBe(true)
    expect(t.has('set_pin_done')).toBe(true)
    expect(t.has('append_notes')).toBe(true)
    expect(t.has('task_update')).toBe(true)
    // mutações pesadas e coordenação: não
    expect(t.has('update_pin')).toBe(false)
    expect(t.has('delete_pin')).toBe(false)
    expect(t.has('set_notes')).toBe(false)
    expect(t.has('spawn_terminal')).toBe(false)
    expect(t.has('task_create')).toBe(false)
    expect(t.has('memory_write')).toBe(true)
    expect(t.has('memory_read')).toBe(true)
  })

  it('os 4 roles cobrem a amostra da matriz (snapshot estrutural)', () => {
    const roles: AgentRole[] = ['orchestrator', 'executor', 'scout', 'reviewer']
    const sample: Record<string, Partial<Record<AgentRole, boolean>>> = {
      list_terminals: { orchestrator: true, executor: true, scout: true, reviewer: true },
      spawn_terminal: { orchestrator: true, executor: false, scout: false, reviewer: false },
      create_pin: { orchestrator: true, executor: true, scout: false, reviewer: true },
      update_pin: { orchestrator: true, executor: true, scout: false, reviewer: false },
      append_notes: { orchestrator: true, executor: true, scout: false, reviewer: true },
      task_create: { orchestrator: true, executor: false, scout: false, reviewer: false },
      task_update: { orchestrator: true, executor: true, scout: false, reviewer: true },
      task_list: { orchestrator: true, executor: true, scout: true, reviewer: true },
      mission_create: { orchestrator: true, executor: false, scout: false, reviewer: false },
      mission_set_status: { orchestrator: true, executor: false, scout: false, reviewer: false },
      memory_read: { orchestrator: true, executor: true, scout: true, reviewer: true },
      memory_write: { orchestrator: true, executor: true, scout: false, reviewer: true },
    }
    for (const [tool, expected] of Object.entries(sample)) {
      for (const role of roles) {
        expect(toolsForRole(role)!.has(tool), `${role}/${tool}`).toBe(expected[role])
      }
    }
  })
})

// ── matriz × registro real da Queen ─────────────────────────────────────────

const { mockStore, data } = vi.hoisted(() => {
  const data: Record<string, unknown> = {}
  const mockStore = { get: (k: string) => data[k], set: vi.fn((k: string, v: unknown) => { data[k] = v }) }
  return { mockStore, data }
})
vi.mock('electron-store', () => ({ default: vi.fn(function () { return mockStore }) }))

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { registerQueenTools } from '../main/queen/tools'
import { Mailbox } from '../main/queen/mailbox'
import { AgentTree } from '../main/queen/agentTree'
import { PinsStore } from '../main/pins/pinsStore'
import { MemoryStore } from '../main/memory/memoryStore'
import { MissionStore } from '../main/missions/missionStore'
import { HandoffStore } from '../main/queen/handoffStore'
import { SquadRuntime } from '../main/queen/squadRuntime'
import { WakeWriter } from '../main/queen/wake'
import { BriefingInjector } from '../main/queen/briefing'

beforeEach(() => {
  for (const k of Object.keys(data)) delete data[k]
  mockStore.set.mockClear()
})

describe('matriz × registerQueenTools', () => {
  it('todo nome da matriz existe no registro real de handlers', () => {
    const mcp = new McpServer({ name: 't', version: '1' })
    const handlers = registerQueenTools(mcp, {
      discussionRunner: { start: vi.fn().mockResolvedValue({ id: 'd1' }) },
      discussionStore: { list: () => [], get: () => null },
      effectiveEntries: () => ({}),
      currentProject: () => null,
      isTrusted: () => true,
      mailbox: new Mailbox(() => 'm1', () => 1),
      bridge: { request: vi.fn().mockResolvedValue([]) },
      notify: vi.fn(),
      agentTree: new AgentTree(() => 1),
      pins: new PinsStore(),
      onPinsChanged: vi.fn(),
      memory: new MemoryStore(),
      onMemoryChanged: vi.fn(),
      missions: new MissionStore(),
      worktrees: { add: vi.fn(), remove: vi.fn(), list: vi.fn(), prune: vi.fn() },
      onMissionsChanged: vi.fn(),
      roleOf: () => undefined,
      hasTerminal: () => false,
      handoffs: new HandoffStore(),
      squad: new SquadRuntime({ kill: async () => {} }),
      wake: new WakeWriter({ write: () => {}, isRunning: () => false }),
      briefing: new BriefingInjector({ write: () => {} }),
      paneRole: () => null,
      missionOf: () => null,
      resolveAgent: () => null,
      onHandoffsChanged: vi.fn(),
      catalog: { search: vi.fn().mockResolvedValue([]), install: vi.fn().mockResolvedValue({ path: '/x' }) },
      recipes: { list: () => [], get: () => null, save: vi.fn() },
      cron: { create: vi.fn(), list: () => [], delete: vi.fn() },
      onRecipesChanged: vi.fn(),
      onCronChanged: vi.fn(),
      media: { list: () => [], isReady: () => false, reveal: () => null, defaultFor: () => null },
      history: { logActivity: vi.fn() },
    })
    const registered = new Set(Object.keys(handlers))
    for (const name of matrixToolNames()) {
      expect(registered.has(name), `matriz tem "${name}" mas registerQueenTools não registra`).toBe(true)
    }
    // matriz é subconjunto (mission_* e outras tools fora da matriz continuam existindo)
    expect(matrixToolNames().size).toBe(Object.keys(ROLE_TOOL_MATRIX).length)
    expect(matrixToolNames().size).toBeLessThanOrEqual(registered.size)
  })
})

// ── resolveHarness ──────────────────────────────────────────────────────────

describe('resolveHarness', () => {
  const defaults = { role: 'reviewer' as const, model: 'opus', effort: 'high' as const }

  it('só defaults → devolve defaults', () => {
    expect(resolveHarness(defaults)).toEqual(defaults)
  })

  it('invocação vence default em model/effort', () => {
    expect(resolveHarness(defaults, { model: 'sonnet', effort: 'low' })).toEqual({
      role: 'reviewer',
      model: 'sonnet',
      effort: 'low',
    })
  })

  it('roster > invocação > default, campo a campo', () => {
    // roster model, invocação effort, default role
    expect(
      resolveHarness(
        { role: 'executor', model: 'opus', effort: 'high' },
        { model: 'sonnet', effort: 'low' },
        { model: 'haiku' },
      ),
    ).toEqual({ role: 'executor', model: 'haiku', effort: 'low' })

    // roster effort, invocação model
    expect(
      resolveHarness(
        { role: 'scout', model: 'opus', effort: 'high' },
        { model: 'sonnet' },
        { effort: 'minimal' },
      ),
    ).toEqual({ role: 'scout', model: 'sonnet', effort: 'minimal' })
  })

  it('role NUNCA é sobrescrito por invocação (HarnessOverride não tem role)', () => {
    const r = resolveHarness(
      { role: 'orchestrator', model: 'opus' },
      { model: 'sonnet', effort: 'low' },
      { model: 'haiku', effort: 'xhigh' },
    )
    expect(r.role).toBe('orchestrator')
    expect(r.model).toBe('haiku')
    expect(r.effort).toBe('xhigh')
  })

  it('campo ausente em todas as fontes permanece undefined (não inventa default)', () => {
    expect(resolveHarness({ role: 'executor' })).toEqual({
      role: 'executor',
      model: undefined,
      effort: undefined,
    })
    expect(resolveHarness({}, { model: 'sonnet' })).toEqual({
      role: undefined,
      model: 'sonnet',
      effort: undefined,
    })
  })

  it('invocação parcial não apaga o outro campo do default', () => {
    expect(resolveHarness(defaults, { model: 'sonnet' })).toEqual({
      role: 'reviewer',
      model: 'sonnet',
      effort: 'high',
    })
  })
})
