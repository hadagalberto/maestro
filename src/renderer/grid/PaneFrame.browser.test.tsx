import { render } from 'vitest-browser-react'
import { expect, test, vi, beforeEach } from 'vitest'

// xterm com WebGL não expõe texto no DOM; e o TerminalPane monta um PTY. Como o
// foco aqui é o header (dot/botões/DnD), stubamos o corpo do terminal.
vi.mock('../term/TerminalPane', () => ({ TerminalPane: () => <div data-testid="term" /> }))

import { PaneFrame } from './PaneFrame'
import { useGrid } from '../store/gridStore'
import { statusColor } from '../state/paneLifecycle'
import { useStatus } from '../store/statusStore'
import { useSettings } from '../store/settingsStore'
import { DEFAULT_CONFIG } from '@shared/types'
import type { StatusSnapshot } from '@shared/status'

const toRgb = (hex: string) => {
  const n = parseInt(hex.slice(1), 16)
  return `rgb(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255})`
}

beforeEach(() => {
  ;(window as unknown as { term: unknown }).term = { invoke: vi.fn().mockResolvedValue(undefined) }
  useGrid.setState({
    panes: [{ id: 'p1', name: 'Alpha', command: 'bash', cwd: '.' }],
    activePaneId: 'p1', exited: {}, status: { p1: 'starting' }, maximizedId: null,
  })
  useStatus.setState({ snapshot: { missions: [], orphanPanes: [] } })
  useSettings.setState({ settings: DEFAULT_CONFIG.settings })
})

// F8 (Painel + badge) — snapshot mínimo com um pane órfão (fora de qualquer missão), molde
// mais simples pra exercitar findPaneStatus sem montar uma missão inteira.
function withOrphanPane(partial: Partial<StatusSnapshot['orphanPanes'][number]>): StatusSnapshot {
  return {
    missions: [],
    orphanPanes: [{
      paneId: 'p1', name: 'Alpha', lifecycle: 'working',
      progress: { done: 0, total: 1, source: 'lifecycle' },
      tokens: { in: 0, out: 0, cacheRead: 0, cacheWrite: 0 },
      costUsd: null,
      ...partial,
    }],
  }
}

test('badge de progresso mostra "3/15" com tasks reais e tooltip com o currentStep', async () => {
  useStatus.setState({
    snapshot: withOrphanPane({ progress: { done: 3, total: 15, source: 'tasks' }, currentStep: 'rodando testes' }),
  })
  const screen = await render(<PaneFrame pane={{ id: 'p1', name: 'Alpha', command: 'bash', cwd: '.' }} hidden={false} />)
  const badge = screen.getByTestId('pane-progress-p1')
  await expect.element(badge).toHaveTextContent('3/15')
  expect(badge.element().getAttribute('title')).toContain('rodando testes')
})

test('badge de progresso some quando não há tasks nem currentStep', async () => {
  useStatus.setState({ snapshot: withOrphanPane({}) })
  await render(<PaneFrame pane={{ id: 'p1', name: 'Alpha', command: 'bash', cwd: '.' }} hidden={false} />)
  expect(document.querySelector('[data-testid="pane-progress-p1"]')).toBeNull()
})

test('faixa de currentStep aparece no rodapé do pane (truncada) por padrão', async () => {
  useStatus.setState({ snapshot: withOrphanPane({ currentStep: 'lendo src/main/index.ts' }) })
  const screen = await render(<PaneFrame pane={{ id: 'p1', name: 'Alpha', command: 'bash', cwd: '.' }} hidden={false} />)
  await expect.element(screen.getByTestId('pane-step-p1')).toHaveTextContent('lendo src/main/index.ts')
})

test('faixa de currentStep some quando showStepBar está desligado em Settings', async () => {
  useStatus.setState({ snapshot: withOrphanPane({ currentStep: 'lendo src/main/index.ts' }) })
  useSettings.setState({ settings: { ...DEFAULT_CONFIG.settings, showStepBar: false } })
  await render(<PaneFrame pane={{ id: 'p1', name: 'Alpha', command: 'bash', cwd: '.' }} hidden={false} />)
  expect(document.querySelector('[data-testid="pane-step-p1"]')).toBeNull()
})

test('dot muda de cor conforme o status no store', async () => {
  // Tailwind não é carregado no browser test → o dot (h-2 w-2) tem 0px; asserta
  // presença/estilo direto no DOM em vez de visibilidade renderizada.
  await render(<PaneFrame pane={{ id: 'p1', name: 'Alpha', command: 'bash', cwd: '.' }} hidden={false} />)
  const dot = () => document.querySelector('[title="iniciando"]') as HTMLElement | null
  await vi.waitFor(() => expect(dot()).toBeTruthy())
  expect(dot()!.style.background).toBe(toRgb(statusColor('starting')))
  // muda o status → dot re-renderiza com nova cor/título
  useGrid.getState().setStatus('p1', 'working')
  await vi.waitFor(() => {
    const d = document.querySelector('[title="trabalhando"]') as HTMLElement | null
    expect(d).toBeTruthy()
    expect(d!.style.background).toBe(toRgb(statusColor('working')))
  })
})

test('header é draggable', async () => {
  const screen = await render(<PaneFrame pane={{ id: 'p1', name: 'Alpha', command: 'bash', cwd: '.' }} hidden={false} />)
  const header = screen.getByText('Alpha').element().parentElement as HTMLElement
  expect(header.getAttribute('draggable')).toBe('true')
})

test('botão maximizar dispara toggleMaximize', async () => {
  const screen = await render(<PaneFrame pane={{ id: 'p1', name: 'Alpha', command: 'bash', cwd: '.' }} hidden={false} />)
  await screen.getByTitle('maximizar').click()
  expect(useGrid.getState().maximizedId).toBe('p1')
})

test('botão hibernar dispara setHibernated(true)', async () => {
  const screen = await render(<PaneFrame pane={{ id: 'p1', name: 'Alpha', command: 'bash', cwd: '.' }} hidden={false} />)
  await screen.getByTitle('hibernar').click()
  expect(useGrid.getState().panes.find((p) => p.id === 'p1')?.hibernated).toBe(true)
})

test('botão fechar remove o pane e mata o PTY', async () => {
  const invoke = (window as unknown as { term: { invoke: ReturnType<typeof vi.fn> } }).term.invoke
  const screen = await render(<PaneFrame pane={{ id: 'p1', name: 'Alpha', command: 'bash', cwd: '.' }} hidden={false} />)
  await screen.getByTitle('fechar').click()
  expect(useGrid.getState().panes).toHaveLength(0)
  expect(invoke).toHaveBeenCalledWith('pty:kill', { id: 'p1' })
})
