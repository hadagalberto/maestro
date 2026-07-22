import { render } from 'vitest-browser-react'
import { expect, test, vi, beforeEach } from 'vitest'
import { CronPanel } from './CronPanel'
import { useCron } from '../store/cronStore'
import type { CronJob } from '@shared/recipes'

const okJob: CronJob = {
  id: 'j1', name: 'Cotação diária', schedule: '0 7 * * *', enabled: true, projectRoot: '/proj', createdAt: 1,
  action: { kind: 'recipe', recipeId: 'builtin-autopilot' },
  lastRun: { at: 1700000000000, ok: true, missionId: 'm1' },
}
const failedJob: CronJob = {
  id: 'j2', name: 'Auditoria semanal', schedule: '0 8 * * 1', enabled: false, projectRoot: '/proj', createdAt: 1,
  action: { kind: 'recipe', recipeId: 'builtin-auditoria-seguranca' },
  lastRun: { at: 1700000000000, ok: false, error: 'receita não encontrada' },
}

beforeEach(() => {
  ;(window as unknown as { term: unknown }).term = {
    invoke: vi.fn().mockImplementation((ch: string, args: { id?: string; enabled?: boolean }) => {
      if (ch === 'cron:list') return Promise.resolve([okJob, failedJob])
      if (ch === 'cron:setEnabled') return Promise.resolve([{ ...okJob, enabled: args.enabled ?? okJob.enabled }, failedJob])
      if (ch === 'cron:delete') return Promise.resolve([failedJob])
      return Promise.resolve(undefined)
    }),
    onCronChanged: vi.fn().mockReturnValue(() => {}),
  }
  useCron.setState({ jobs: [] })
})

test('lista os jobs com nome, expressão e projeto', async () => {
  const screen = await render(<CronPanel />)
  await expect.element(screen.getByText('Cotação diária')).toBeVisible()
  await expect.element(screen.getByText('0 7 * * *')).toBeVisible()
})

test('toggle chama cron:setEnabled', async () => {
  const screen = await render(<CronPanel />)
  await screen.getByTestId('cron-toggle-j1').click()
  expect(window.term.invoke).toHaveBeenCalledWith('cron:setEnabled', { id: 'j1', enabled: false })
})

test('erro do último run fica visível (título com a mensagem)', async () => {
  const screen = await render(<CronPanel />)
  const status = screen.getByTestId('cron-run-status-j2')
  await expect.element(status).toHaveTextContent('⚠')
  const el = status.element() as HTMLElement
  expect(el.getAttribute('title')).toContain('receita não encontrada')
})

test('run ok mostra ✓; executar agora chama cron:runNow', async () => {
  const screen = await render(<CronPanel />)
  await expect.element(screen.getByTestId('cron-run-status-j1')).toHaveTextContent('✓')
  await screen.getByTestId('cron-runnow-j1').click()
  expect(window.term.invoke).toHaveBeenCalledWith('cron:runNow', { id: 'j1' })
})

test('excluir chama cron:delete', async () => {
  const screen = await render(<CronPanel />)
  await screen.getByTestId('cron-delete-j1').click()
  expect(window.term.invoke).toHaveBeenCalledWith('cron:delete', { id: 'j1' })
})

test('aviso fixo sobre o app precisar estar aberto', async () => {
  const screen = await render(<CronPanel />)
  await expect.element(screen.getByText('Agendamentos rodam apenas com o Maestro aberto.')).toBeVisible()
})
