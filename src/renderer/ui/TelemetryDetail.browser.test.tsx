import { render } from 'vitest-browser-react'
import { expect, test, describe } from 'vitest'
import type { PaneConfig } from '@shared/types'
import type { PaneTelemetry, TelemetrySnapshot } from '@shared/telemetry'
import { TelemetryDetail, subtreeIds } from './TelemetryDetail'

const pane = (id: string, parentId?: string): PaneConfig =>
  ({ id, name: id, command: 'claude', cwd: '/p', ...(parentId ? { parentId } : {}) })

const tele = (id: string, extra: Partial<PaneTelemetry> = {}): PaneTelemetry => ({
  paneId: id, source: 'claude', tokensIn: 0, cacheRead: 0, cacheWrite: 0, tokensOut: 0,
  costUsd: null, costIncomplete: false, updatedAt: 1, ...extra,
})

describe('subtreeIds', () => {
  test('self + descendentes em profundidade', () => {
    const panes = [pane('a'), pane('b', 'a'), pane('c', 'b'), pane('d')]
    expect(subtreeIds(panes, 'a')).toEqual(['a', 'b', 'c'])
    expect(subtreeIds(panes, 'd')).toEqual(['d'])
  })
})

describe('TelemetryDetail', () => {
  const panes = [pane('orch'), pane('w1', 'orch'), pane('w2', 'orch')]
  const snap: TelemetrySnapshot = {
    orch: tele('orch', { tokensIn: 38, tokensOut: 10_240, cacheRead: 1_153_784, cacheWrite: 46_289, costUsd: 1.30 }),
    w1: tele('w1', { tokensIn: 16, tokensOut: 11_962, cacheRead: 396_433, cacheWrite: 34_188, costUsd: 0.50 }),
    w2: tele('w2', { source: 'estimate', tokensOut: 2_000 }),
  }

  test('agrega subárvore e lista uma linha por pane', async () => {
    const screen = await render(<TelemetryDetail pane={panes[0]} panes={panes} snap={snap} />)
    await expect.element(screen.getByTestId('tele-detail-orch')).toBeVisible()
    // 3 linhas: próprio + 2 workers
    await expect.element(screen.getByTestId('tele-row-orch')).toBeVisible()
    await expect.element(screen.getByTestId('tele-row-w1')).toBeVisible()
    await expect.element(screen.getByTestId('tele-row-w2')).toBeVisible()
    // linha do próprio é rotulada
    await expect.element(screen.getByTestId('tele-row-orch')).toHaveTextContent('orch (próprio)')
    // worker de estimativa mostra out estimado
    await expect.element(screen.getByTestId('tele-row-w2')).toHaveTextContent('~2k out (estim.)')
  })

  test('nada telemetrado → não renderiza', async () => {
    const screen = await render(<TelemetryDetail pane={pane('x')} panes={[pane('x')]} snap={{}} />)
    expect(screen.container.textContent).toBe('')
  })
})
