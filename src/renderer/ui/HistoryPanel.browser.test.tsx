import { render } from 'vitest-browser-react'
import { expect, test, vi, beforeEach } from 'vitest'
import { HistoryPanel } from './HistoryPanel'
import { useHistory } from '../store/historyStore'
import type { TokenUsageQueryResult, ActivityRow } from '@shared/ipc'

const SUMMARY: TokenUsageQueryResult = {
  rows: [],
  summary: {
    byMission: [{ key: 'm1', inputTokens: 1000, outputTokens: 500, cacheReadTokens: 0, cacheWriteTokens: 0, costUsd: 0.05, count: 2 }],
    byAgent: [{ key: 'reviewer-1', inputTokens: 1000, outputTokens: 500, cacheReadTokens: 0, cacheWriteTokens: 0, costUsd: 0.05, count: 2 }],
    byModel: [{ key: 'claude-sonnet-5', inputTokens: 1000, outputTokens: 500, cacheReadTokens: 0, cacheWriteTokens: 0, costUsd: 0.05, count: 2 }],
    byDay: [{ key: '2026-07-22', inputTokens: 1000, outputTokens: 500, cacheReadTokens: 0, cacheWriteTokens: 0, costUsd: 0.05, count: 2 }],
    totals: { inputTokens: 1000, outputTokens: 500, cacheReadTokens: 0, cacheWriteTokens: 0, costUsd: 0.05, count: 2 },
  },
}
const ACTIVITY: ActivityRow[] = [
  { id: 'a1', ts: 1700000000000, category: 'mission', level: 'info', message: 'missão "Auth" criada' },
  { id: 'a2', ts: 1700000001000, category: 'pane', level: 'warn', message: 'pane "w1" encerrado (code 1)' },
]

let invoke: ReturnType<typeof vi.fn>

beforeEach(() => {
  invoke = vi.fn(async (ch: string, args?: unknown) => {
    if (ch === 'history:tokenUsage') return SUMMARY
    if (ch === 'history:activity') {
      const f = args as { category?: string; level?: string } | undefined
      let rows = ACTIVITY
      if (f?.category) rows = rows.filter((r) => r.category === f.category)
      if (f?.level) rows = rows.filter((r) => r.level === f.level)
      return rows
    }
    return undefined
  })
  ;(window as unknown as { term: unknown }).term = { invoke, onHistoryChanged: vi.fn().mockReturnValue(() => {}) }
  useHistory.setState({ summary: null, rows: [], activity: [] })
})

test('aba Custo mostra total agregado + tabelas por missão/agente/modelo', async () => {
  const screen = await render(<HistoryPanel onClose={() => {}} />)
  await vi.waitFor(() => expect(invoke).toHaveBeenCalledWith('history:tokenUsage', {}))
  await expect.element(screen.getByTestId('history-total-cost')).toHaveTextContent('$0.0500')
  await expect.element(screen.getByText('m1')).toBeVisible()
  await expect.element(screen.getByText('reviewer-1')).toBeVisible()
  await expect.element(screen.getByText('claude-sonnet-5')).toBeVisible()
})

test('sem histórico ainda → mensagem vazia', async () => {
  invoke = vi.fn(async (ch: string) => {
    if (ch === 'history:tokenUsage') {
      return { rows: [], summary: { byMission: [], byAgent: [], byModel: [], byDay: [], totals: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, costUsd: 0, count: 0 } } }
    }
    return []
  })
  ;(window as unknown as { term: unknown }).term = { invoke, onHistoryChanged: vi.fn().mockReturnValue(() => {}) }
  const screen = await render(<HistoryPanel onClose={() => {}} />)
  await expect.element(screen.getByText('sem histórico de custo ainda')).toBeVisible()
})

test('aba Atividade lista os eventos e filtra por categoria', async () => {
  const screen = await render(<HistoryPanel onClose={() => {}} />)
  await screen.getByTestId('history-tab-atividade').click()
  await expect.element(screen.getByTestId('activity-a1')).toHaveTextContent('missão "Auth" criada')
  await expect.element(screen.getByTestId('activity-a2')).toHaveTextContent('pane "w1" encerrado')

  await screen.getByLabelText('categoria').selectOptions('missão')
  await vi.waitFor(() => expect(invoke).toHaveBeenCalledWith('history:activity', { category: 'mission', level: undefined }))
})

test('fechar chama onClose', async () => {
  const onClose = vi.fn()
  const screen = await render(<HistoryPanel onClose={onClose} />)
  await screen.getByText('fechar').click()
  expect(onClose).toHaveBeenCalled()
})
