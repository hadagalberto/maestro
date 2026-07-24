import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { StatusService } from './statusService'
import type { AgentNode } from '../queen/agentTree'
import type { Mission } from '@shared/missions'

function mission(over: Partial<Mission> = {}): Mission {
  return { id: 'm1', name: 'M', mode: 'squad', status: 'running', intake: '', paneIds: ['p1'], createdAt: 0, ...over }
}
function node(over: Partial<AgentNode> = {}): AgentNode {
  return { id: 'p1', name: 'worker', command: 'claude', status: 'running', createdAt: 0, ...over }
}

function makeSvc(t: { now: number }, overrides: Partial<{ nodes: Map<string, AgentNode>; missions: Mission[] }> = {}) {
  const nodes = overrides.nodes ?? new Map<string, AgentNode>([['p1', node()]])
  const missionList = overrides.missions ?? [mission()]
  const emit = vi.fn()
  const svc = new StatusService({
    currentProject: () => '/proj',
    missions: { list: () => missionList, listTasks: () => [] },
    handoffs: { list: () => [] },
    agentTree: { get: (id: string) => nodes.get(id), all: () => [...nodes.values()] },
    telemetry: { snapshot: () => ({}) },
    emit,
    now: () => t.now,
    debounceMs: 500,
  })
  return { svc, emit, nodes }
}

describe('StatusService', () => {
  let t: { now: number }
  beforeEach(() => { t = { now: 1000 } })
  afterEach(() => { vi.useRealTimers() })

  it('snapshot() sem projeto aberto devolve vazio', () => {
    const { svc } = makeSvc(t)
    const svc2 = new StatusService({
      currentProject: () => null,
      missions: { list: () => [], listTasks: () => [] },
      handoffs: { list: () => [] },
      agentTree: { get: () => undefined, all: () => [] },
      telemetry: { snapshot: () => ({}) },
      emit: vi.fn(),
    })
    expect(svc2.snapshot()).toEqual({ missions: [], orphanPanes: [] })
    svc.dispose()
  })

  it('snapshot() reflete o pane anexado à missão com lifecycle "starting" antes de qualquer output', () => {
    const { svc } = makeSvc(t)
    svc.paneOpened('p1')
    const snap = svc.snapshot()
    expect(snap.missions[0].panes[0]).toMatchObject({ paneId: 'p1', lifecycle: 'starting' })
    svc.dispose()
  })

  it('noteOutput atualiza lastOutputAt (lifecycle -> working) e currentStep', () => {
    const { svc } = makeSvc(t)
    svc.paneOpened('p1')
    svc.noteOutput('p1', 'compilando módulo X\n')
    const snap = svc.snapshot()
    expect(snap.missions[0].panes[0].lifecycle).toBe('working')
    expect(snap.missions[0].panes[0].currentStep).toBe('compilando módulo X')
    svc.dispose()
  })

  it('paneRemoved limpa o tracking (currentStep some, mas o node pode seguir no AgentTree)', () => {
    const { svc } = makeSvc(t)
    svc.paneOpened('p1')
    svc.noteOutput('p1', 'passo 1\n')
    expect(svc.snapshot().missions[0].panes[0].currentStep).toBe('passo 1')
    svc.paneRemoved('p1')
    expect(svc.snapshot().missions[0].panes[0].currentStep).toBeUndefined()
    svc.dispose()
  })

  it('debounce: várias chamadas de markDirty numa janela emitem UMA vez só', () => {
    vi.useFakeTimers()
    const { svc, emit } = makeSvc(t)
    svc.noteOutput('p1', 'a\n')
    svc.noteOutput('p1', 'b\n')
    svc.noteOutput('p1', 'c\n')
    expect(emit).not.toHaveBeenCalled()
    vi.advanceTimersByTime(500)
    expect(emit).toHaveBeenCalledTimes(1)
    svc.dispose()
  })

  it('debounce: após a janela fechar, uma nova rajada agenda uma NOVA emissão', () => {
    vi.useFakeTimers()
    const { svc, emit } = makeSvc(t)
    svc.noteOutput('p1', 'a\n')
    vi.advanceTimersByTime(500)
    expect(emit).toHaveBeenCalledTimes(1)
    svc.noteOutput('p1', 'b\n')
    svc.noteOutput('p1', 'c\n')
    vi.advanceTimersByTime(500)
    expect(emit).toHaveBeenCalledTimes(2)
    svc.dispose()
  })

  it('dispose() cancela um push pendente', () => {
    vi.useFakeTimers()
    const { svc, emit } = makeSvc(t)
    svc.markDirty()
    svc.dispose()
    vi.advanceTimersByTime(1000)
    expect(emit).not.toHaveBeenCalled()
  })
})
