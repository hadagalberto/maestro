import { describe, expect, test } from 'vitest'
import type { StatusSnapshot } from '@shared/status'
import { findPaneStatus } from './statusStore'

function paneView(paneId: string) {
  return {
    paneId, name: paneId, lifecycle: 'working' as const,
    progress: { done: 0, total: 1, source: 'lifecycle' as const },
    tokens: { in: 0, out: 0, cacheRead: 0, cacheWrite: 0 },
    costUsd: null,
  }
}

describe('findPaneStatus', () => {
  test('encontra o pane dentro de uma missão', () => {
    const snap: StatusSnapshot = {
      missions: [{
        id: 'm1', name: 'M1', status: 'running', tasks: { done: 0, total: 0 },
        custoTotal: 0, panes: [paneView('p1')], handoffsRecentes: [],
      }],
      orphanPanes: [],
    }
    expect(findPaneStatus(snap, 'p1')?.paneId).toBe('p1')
  })

  test('encontra o pane entre os órfãos quando não pertence a nenhuma missão', () => {
    const snap: StatusSnapshot = { missions: [], orphanPanes: [paneView('p2')] }
    expect(findPaneStatus(snap, 'p2')?.paneId).toBe('p2')
  })

  test('retorna undefined quando o pane não está no snapshot', () => {
    const snap: StatusSnapshot = { missions: [], orphanPanes: [] }
    expect(findPaneStatus(snap, 'ghost')).toBeUndefined()
  })
})
