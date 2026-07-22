import { render } from 'vitest-browser-react'
import { expect, test, describe } from 'vitest'
import type { PaneTelemetry } from '@shared/telemetry'
import { TelemetryBadge, fmtTokens, fmtCost } from './TelemetryBadge'

const t = (extra: Partial<PaneTelemetry> = {}): PaneTelemetry => ({
  paneId: 'p1', source: 'claude', tokensIn: 0, cacheRead: 0, cacheWrite: 0, tokensOut: 0,
  costUsd: null, costIncomplete: false, updatedAt: 1, ...extra,
})

describe('fmtTokens', () => {
  test('casos de borda', () => {
    expect(fmtTokens(0)).toBe('0')
    expect(fmtTokens(999)).toBe('999')
    expect(fmtTokens(1000)).toBe('1k')
    expect(fmtTokens(9_700)).toBe('9.7k')
    expect(fmtTokens(132_400)).toBe('132k')
    expect(fmtTokens(1_300_000)).toBe('1.3M')
  })
})

describe('fmtCost', () => {
  test('casos de borda', () => {
    expect(fmtCost(0.14)).toBe('$0.14')
    expect(fmtCost(0.001)).toBe('<$0.01')
    expect(fmtCost(0)).toBe('$0.00')
    expect(fmtCost(1)).toBe('$1.00')
  })
})

describe('TelemetryBadge', () => {
  test('claude: chips separados de custo, entrada, saida, R e W', async () => {
    const screen = await render(<TelemetryBadge t={t({ source: 'claude', tokensIn: 130_000, cacheRead: 2_000, cacheWrite: 400, tokensOut: 12_000, costUsd: 0.14 })} />)
    await expect.element(screen.getByTestId('tele-cost')).toHaveTextContent('$0.14')
    await expect.element(screen.getByTestId('tele-in')).toHaveTextContent('130k')
    await expect.element(screen.getByTestId('tele-out')).toHaveTextContent('12k')
    await expect.element(screen.getByTestId('tele-r')).toHaveTextContent('R2k')
    await expect.element(screen.getByTestId('tele-w')).toHaveTextContent('W400')
  })

  test('estimate: chip unico ~2k', async () => {
    const screen = await render(<TelemetryBadge t={t({ source: 'estimate', tokensOut: 2_000 })} />)
    await expect.element(screen.getByTestId('tele-estimate')).toHaveTextContent('~2k')
  })

  test('custo null -> sem chip de custo; cache zerado -> sem R/W', async () => {
    const screen = await render(<TelemetryBadge t={t({ source: 'codex', tokensIn: 21_000, tokensOut: 53, costUsd: null })} />)
    await expect.element(screen.getByTestId('tele-in')).toHaveTextContent('21k')
    await expect.element(screen.getByTestId('tele-out')).toHaveTextContent('53')
    expect(screen.container.querySelector('[data-testid="tele-cost"]')).toBeNull()
    expect(screen.container.querySelector('[data-testid="tele-r"]')).toBeNull()
    expect(screen.container.querySelector('[data-testid="tele-w"]')).toBeNull()
  })

  test('costIncomplete -> sufixo ~ no chip de custo', async () => {
    const screen = await render(<TelemetryBadge t={t({ source: 'claude', tokensIn: 100, tokensOut: 20, costUsd: 0.05, costIncomplete: true })} />)
    await expect.element(screen.getByTestId('tele-cost')).toHaveTextContent('$0.05~')
  })

  test('null -> nao renderiza nada', async () => {
    const screen = await render(<TelemetryBadge t={null} />)
    expect(screen.container.textContent).toBe('')
  })

  test("source 'none' -> nao renderiza nada", async () => {
    const screen = await render(<TelemetryBadge t={t({ source: 'none' })} />)
    expect(screen.container.textContent).toBe('')
  })
})
