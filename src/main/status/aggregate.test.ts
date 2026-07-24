import { describe, it, expect } from 'vitest'
import { aggregateStatus, deriveLifecycle, type PaneRuntimeInfo } from './aggregate'
import type { Mission, MissionTask } from '@shared/missions'
import type { Handoff } from '@shared/queen'
import type { TelemetrySnapshot } from '@shared/telemetry'

const NOW = 1_000_000

function mission(over: Partial<Mission> = {}): Mission {
  return {
    id: 'm1', name: 'Missão', mode: 'squad', status: 'running', intake: '', paneIds: [],
    createdAt: NOW, ...over,
  }
}
function task(over: Partial<MissionTask> = {}): MissionTask {
  return { id: 't1', titulo: 'fazer x', estado: 'todo', autor: 'a', missionId: 'm1', createdAt: NOW, updatedAt: NOW, ...over }
}
function handoff(over: Partial<Handoff> = {}): Handoff {
  return {
    id: 'h1', missionId: 'm1', projectRoot: '/proj', from: { terminalId: 'p1', agentName: 'worker' },
    to: 'orc', status: 'done', summary: 'ok', artifacts: [], createdAt: NOW, acceptedAt: NOW, ...over,
  }
}
function pane(over: Partial<PaneRuntimeInfo> = {}): PaneRuntimeInfo {
  return { paneId: 'p1', name: 'worker-1', status: 'running', lastOutputAt: NOW, ...over }
}

describe('deriveLifecycle', () => {
  it('exited code 0 -> done; code != 0 -> error', () => {
    expect(deriveLifecycle('exited', 0, null, NOW, 4000)).toBe('done')
    expect(deriveLifecycle('exited', 1, null, NOW, 4000)).toBe('error')
  })
  it('running sem output ainda -> starting', () => {
    expect(deriveLifecycle('running', undefined, null, NOW, 4000)).toBe('starting')
  })
  it('running com output recente -> working; silêncio > idleMs -> idle', () => {
    expect(deriveLifecycle('running', undefined, NOW - 100, NOW, 4000)).toBe('working')
    expect(deriveLifecycle('running', undefined, NOW - 5000, NOW, 4000)).toBe('idle')
  })
})

describe('aggregateStatus', () => {
  it('mission com pane anexado: tasks {done,total} da missão inteira, progress do pane por tasks do paneId', () => {
    const snap = aggregateStatus({
      missions: [mission({ paneIds: ['p1'] })],
      tasks: [
        task({ id: 't1', estado: 'done', paneId: 'p1' }),
        task({ id: 't2', estado: 'todo', paneId: 'p1' }),
        task({ id: 't3', estado: 'todo' }), // sem paneId — conta na missão, não no pane
      ],
      handoffs: [],
      panes: [pane()],
      telemetry: {},
      now: NOW,
    })
    expect(snap.missions).toHaveLength(1)
    const m = snap.missions[0]
    expect(m.tasks).toEqual({ done: 1, total: 3 })
    expect(m.panes).toHaveLength(1)
    expect(m.panes[0].progress).toEqual({ done: 1, total: 2, source: 'tasks' })
  })

  it('pane sem tasks atribuídas cai no fallback de lifecycle (0/1 ou 1/1)', () => {
    const working = aggregateStatus({
      missions: [mission({ paneIds: ['p1'] })], tasks: [], handoffs: [],
      panes: [pane({ lastOutputAt: NOW })], telemetry: {}, now: NOW,
    })
    expect(working.missions[0].panes[0].progress).toEqual({ done: 0, total: 1, source: 'lifecycle' })

    const done = aggregateStatus({
      missions: [mission({ paneIds: ['p1'] })], tasks: [], handoffs: [],
      panes: [pane({ status: 'exited', exitCode: 0 })], telemetry: {}, now: NOW,
    })
    expect(done.missions[0].panes[0].progress).toEqual({ done: 1, total: 1, source: 'lifecycle' })
  })

  it('telemetria alimenta tokens/costUsd do pane e custoTotal da missão', () => {
    const telemetry: TelemetrySnapshot = {
      p1: { paneId: 'p1', source: 'claude', tokensIn: 100, tokensOut: 50, cacheRead: 10, cacheWrite: 5, costUsd: 0.02, costIncomplete: false, updatedAt: NOW },
      p2: { paneId: 'p2', source: 'claude', tokensIn: 20, tokensOut: 10, cacheRead: 0, cacheWrite: 0, costUsd: 0.01, costIncomplete: false, updatedAt: NOW },
    }
    const snap = aggregateStatus({
      missions: [mission({ paneIds: ['p1', 'p2'] })], tasks: [], handoffs: [],
      panes: [pane({ paneId: 'p1' }), pane({ paneId: 'p2' })], telemetry, now: NOW,
    })
    const p1 = snap.missions[0].panes.find((p) => p.paneId === 'p1')!
    expect(p1.tokens).toEqual({ in: 100, out: 50, cacheRead: 10, cacheWrite: 5 })
    expect(p1.costUsd).toBe(0.02)
    expect(snap.missions[0].custoTotal).toBeCloseTo(0.03)
  })

  it('pane sem telemetria ainda -> tokens zerados, costUsd null', () => {
    const snap = aggregateStatus({
      missions: [mission({ paneIds: ['p1'] })], tasks: [], handoffs: [], panes: [pane()], telemetry: {}, now: NOW,
    })
    const p = snap.missions[0].panes[0]
    expect(p.tokens).toEqual({ in: 0, out: 0, cacheRead: 0, cacheWrite: 0 })
    expect(p.costUsd).toBeNull()
    expect(snap.missions[0].custoTotal).toBe(0)
  })

  it('handoffsRecentes filtra por missão e respeita o cap handoffsPerMission', () => {
    const handoffs = [
      handoff({ id: 'h3', missionId: 'm1', createdAt: NOW + 2, acceptedAt: NOW + 2 }),
      handoff({ id: 'h2', missionId: 'm1', createdAt: NOW + 1, acceptedAt: NOW + 1 }),
      handoff({ id: 'h1', missionId: 'm1', createdAt: NOW, acceptedAt: NOW }),
      handoff({ id: 'hx', missionId: 'outra', createdAt: NOW, acceptedAt: NOW }),
    ] // já em ordem MRU (mais recente primeiro), como HandoffStore.list devolve
    const snap = aggregateStatus({
      missions: [mission()], tasks: [], handoffs, panes: [], telemetry: {}, now: NOW, handoffsPerMission: 2,
    })
    expect(snap.missions[0].handoffsRecentes.map((h) => h.id)).toEqual(['h3', 'h2'])
  })

  it('lastHandoffAt do pane = max(acceptedAt) entre handoffs onde o pane é from ou to', () => {
    const handoffs = [
      handoff({ id: 'h1', from: { terminalId: 'p1', agentName: 'w' }, to: 'orc', acceptedAt: NOW - 10 }),
      handoff({ id: 'h2', from: { terminalId: 'other', agentName: 'w2' }, to: 'p1', acceptedAt: NOW - 1 }),
    ]
    const snap = aggregateStatus({
      missions: [mission({ paneIds: ['p1'] })], tasks: [], handoffs, panes: [pane()], telemetry: {}, now: NOW,
    })
    expect(snap.missions[0].panes[0].lastHandoffAt).toBe(NOW - 1)
  })

  it('pane anexado à missão mas ausente do AgentTree é omitido (sem crash)', () => {
    const snap = aggregateStatus({
      missions: [mission({ paneIds: ['p1', 'p-sumiu'] })], tasks: [], handoffs: [],
      panes: [pane({ paneId: 'p1' })], telemetry: {}, now: NOW,
    })
    expect(snap.missions[0].panes.map((p) => p.paneId)).toEqual(['p1'])
  })

  it('orphanPanes: panes vivos que não pertencem a nenhuma missão', () => {
    const snap = aggregateStatus({
      missions: [mission({ paneIds: ['p1'] })], tasks: [], handoffs: [],
      panes: [pane({ paneId: 'p1' }), pane({ paneId: 'p2', name: 'solo' })], telemetry: {}, now: NOW,
    })
    expect(snap.orphanPanes.map((p) => p.paneId)).toEqual(['p2'])
    expect(snap.missions[0].panes.map((p) => p.paneId)).toEqual(['p1'])
  })

  it('missões sem pane algum -> panes vazio, custoTotal 0', () => {
    const snap = aggregateStatus({ missions: [mission()], tasks: [], handoffs: [], panes: [], telemetry: {}, now: NOW })
    expect(snap.missions[0].panes).toEqual([])
    expect(snap.missions[0].custoTotal).toBe(0)
  })

  it('gateReason passa adiante quando presente', () => {
    const snap = aggregateStatus({
      missions: [mission({ status: 'gate', gateReason: 'aguardando aprovação' })],
      tasks: [], handoffs: [], panes: [], telemetry: {}, now: NOW,
    })
    expect(snap.missions[0].status).toBe('gate')
    expect(snap.missions[0].gateReason).toBe('aguardando aprovação')
  })
})
