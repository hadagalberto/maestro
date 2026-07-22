import { describe, it, expect, beforeEach, vi } from 'vitest'
import type { PaneTelemetry, TelemetrySnapshot } from '@shared/telemetry'
import { useTelemetry, sumPanes } from './telemetryStore'

const t = (extra: Partial<PaneTelemetry> = {}): PaneTelemetry => ({
  paneId: 'p', source: 'claude', tokensIn: 0, cacheRead: 0, cacheWrite: 0, tokensOut: 0,
  costUsd: null, costIncomplete: false, updatedAt: 1, ...extra,
})

const invoke = vi.fn()
beforeEach(() => {
  invoke.mockReset()
  // @ts-expect-error test stub for window.term
  globalThis.window = { term: { invoke } }
  useTelemetry.setState({ byPane: {} })
})

describe('useTelemetry (renderer)', () => {
  it('hydrate busca telemetry:get e preenche byPane', async () => {
    const snap: TelemetrySnapshot = { p1: t({ paneId: 'p1' }) }
    invoke.mockResolvedValue(snap)
    await useTelemetry.getState().hydrate()
    expect(invoke).toHaveBeenCalledWith('telemetry:get', undefined)
    expect(useTelemetry.getState().byPane).toEqual(snap)
  })

  it('apply substitui byPane com o snapshot recebido do push', () => {
    const snap: TelemetrySnapshot = { p1: t({ paneId: 'p1' }) }
    useTelemetry.getState().apply(snap)
    expect(useTelemetry.getState().byPane).toEqual(snap)
  })
})

describe('sumPanes', () => {
  it('soma tokens/custo de todos os panes da lista', () => {
    const snap: TelemetrySnapshot = {
      p1: t({ paneId: 'p1', tokensIn: 100, tokensOut: 20, costUsd: 0.1 }),
      p2: t({ paneId: 'p2', tokensIn: 50, tokensOut: 10, costUsd: 0.05 }),
    }
    const sum = sumPanes(snap, ['p1', 'p2'])
    expect(sum?.tokensIn).toBe(150)
    expect(sum?.tokensOut).toBe(30)
    expect(sum?.costUsd).toBeCloseTo(0.15, 5)
  })

  it('costUsd null quando NENHUM pane tem custo (todos null)', () => {
    const snap: TelemetrySnapshot = {
      p1: t({ paneId: 'p1', source: 'codex', costUsd: null }),
      p2: t({ paneId: 'p2', source: 'codex', costUsd: null }),
    }
    const sum = sumPanes(snap, ['p1', 'p2'])
    expect(sum?.costUsd).toBeNull()
  })

  it('costUsd soma parcial quando ALGUM pane tem custo e outro não', () => {
    const snap: TelemetrySnapshot = {
      p1: t({ paneId: 'p1', costUsd: 0.2 }),
      p2: t({ paneId: 'p2', source: 'codex', costUsd: null }),
    }
    const sum = sumPanes(snap, ['p1', 'p2'])
    expect(sum?.costUsd).toBeCloseTo(0.2, 5)
  })

  it('costIncomplete = OR entre os panes', () => {
    const snap: TelemetrySnapshot = {
      p1: t({ paneId: 'p1', costIncomplete: false }),
      p2: t({ paneId: 'p2', costIncomplete: true }),
    }
    expect(sumPanes(snap, ['p1', 'p2'])?.costIncomplete).toBe(true)
  })

  it("source 'estimate' se algum pane for estimate", () => {
    const snap: TelemetrySnapshot = {
      p1: t({ paneId: 'p1', source: 'claude' }),
      p2: t({ paneId: 'p2', source: 'estimate' }),
    }
    expect(sumPanes(snap, ['p1', 'p2'])?.source).toBe('estimate')
  })

  it('ignora panes ausentes/source none; null se sobrar vazio', () => {
    const snap: TelemetrySnapshot = { p1: t({ paneId: 'p1', source: 'none' }) }
    expect(sumPanes(snap, ['p1', 'inexistente'])).toBeNull()
  })

  it('lista vazia → null', () => {
    expect(sumPanes({}, [])).toBeNull()
  })
})
