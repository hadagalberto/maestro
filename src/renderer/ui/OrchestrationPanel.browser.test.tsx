import { render } from 'vitest-browser-react'
import { expect, test, vi, beforeEach } from 'vitest'
import type { StatusSnapshot } from '@shared/status'
import { OrchestrationPanel } from './OrchestrationPanel'
import { useStatus } from '../store/statusStore'

const SNAPSHOT: StatusSnapshot = {
  missions: [
    {
      id: 'm-gate',
      name: 'Auth revamp',
      status: 'gate',
      gateReason: 'plano pronto — aprovar?',
      tasks: { done: 3, total: 5 },
      custoTotal: 0.42,
      panes: [
        {
          paneId: 'p-orch',
          name: 'maestro',
          role: 'orchestrator',
          lifecycle: 'working',
          currentStep: 'delegando task para executor',
          progress: { done: 3, total: 5, source: 'tasks' },
          tokens: { in: 1200, out: 300, cacheRead: 0, cacheWrite: 0 },
          costUsd: 0.3,
        },
        {
          paneId: 'p-exec',
          name: 'executor-1',
          role: 'executor',
          lifecycle: 'idle',
          progress: { done: 1, total: 1, source: 'lifecycle' },
          tokens: { in: 500, out: 100, cacheRead: 0, cacheWrite: 0 },
          costUsd: 0.12,
        },
      ],
      handoffsRecentes: [
        {
          id: 'h1',
          missionId: 'm-gate',
          projectRoot: '/proj',
          from: { terminalId: 'p-exec', agentName: 'executor-1' },
          to: 'p-orch',
          status: 'done',
          summary: 'implementei o endpoint de refresh token',
          artifacts: [],
          createdAt: 1,
          acceptedAt: 1,
        },
      ],
    },
  ],
  orphanPanes: [],
}

beforeEach(() => {
  ;(window as unknown as { term: unknown }).term = { invoke: vi.fn().mockResolvedValue(undefined) }
  useStatus.setState({ snapshot: SNAPSHOT })
})

test('lista missões com progresso de tasks e custo agregado no rodapé', async () => {
  const screen = await render(<OrchestrationPanel onClose={() => {}} />)
  await expect.element(screen.getByTestId('orch-mission-m-gate')).toBeVisible()
  await expect.element(screen.getByText('Auth revamp')).toBeVisible()
  await expect.element(screen.getByTestId('orch-mission-tasks-m-gate')).toHaveTextContent('3/5')
  await expect.element(screen.getByTestId('orchestration-total-cost')).toHaveTextContent('$0.42')
})

test('mostra gate pendente com Aprovar/Rejeitar reusando mission:gate', async () => {
  const invoke = vi.fn().mockResolvedValue(undefined)
  ;(window as unknown as { term: unknown }).term = { invoke }
  const screen = await render(<OrchestrationPanel onClose={() => {}} />)
  await expect.element(screen.getByTestId('orch-gate-m-gate')).toBeVisible()
  await expect.element(screen.getByTestId('orch-gate-reason-m-gate')).toHaveTextContent('plano pronto')
  await screen.getByTestId('orch-gate-approve-m-gate').click()
  await vi.waitFor(() => {
    expect(invoke).toHaveBeenCalledWith('mission:gate', expect.objectContaining({ id: 'm-gate', approve: true }))
  })
})

test('rejeitar envia a nota digitada', async () => {
  const invoke = vi.fn().mockResolvedValue(undefined)
  ;(window as unknown as { term: unknown }).term = { invoke }
  const screen = await render(<OrchestrationPanel onClose={() => {}} />)
  await screen.getByTestId('orch-gate-note-m-gate').fill('faltou testar')
  await screen.getByTestId('orch-gate-reject-m-gate').click()
  await vi.waitFor(() => {
    expect(invoke).toHaveBeenCalledWith('mission:gate', expect.objectContaining({ id: 'm-gate', approve: false, note: 'faltou testar' }))
  })
})

test('lista panes com role, lifecycle e passo atual', async () => {
  const screen = await render(<OrchestrationPanel onClose={() => {}} />)
  await expect.element(screen.getByTestId('orch-pane-p-orch')).toBeVisible()
  await expect.element(screen.getByTestId('orch-pane-p-orch')).toHaveTextContent('maestro')
  await expect.element(screen.getByTestId('orch-pane-p-orch')).toHaveTextContent('delegando task para executor')
  await expect.element(screen.getByTestId('orch-pane-progress-p-orch')).toHaveTextContent('3/5')
  await expect.element(screen.getByTestId('orch-pane-p-exec')).toHaveTextContent('executor-1')
})

test('feed de handoffs recentes aparece na missão', async () => {
  const screen = await render(<OrchestrationPanel onClose={() => {}} />)
  await expect.element(screen.getByTestId('orch-handoff-h1')).toHaveTextContent('executor-1')
  await expect.element(screen.getByTestId('orch-handoff-h1')).toHaveTextContent('implementei o endpoint de refresh token')
})

test('sem missões ainda → mensagem vazia', async () => {
  useStatus.setState({ snapshot: { missions: [], orphanPanes: [] } })
  const screen = await render(<OrchestrationPanel onClose={() => {}} />)
  await expect.element(screen.getByText('nenhuma missão ainda')).toBeVisible()
})

test('fechar chama onClose', async () => {
  const onClose = vi.fn()
  const screen = await render(<OrchestrationPanel onClose={onClose} />)
  await screen.getByText('fechar').click()
  expect(onClose).toHaveBeenCalled()
})
