import { test, expect, _electron as electron } from '@playwright/test'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

/**
 * F2 §7 — fluxo wizard → sidebar → pane attach → tasks panel read-only.
 * Worktree real fica coberto pela integration (worktreeService.integration.test.ts);
 * o projeto de fixture do e2e não precisa ser repo git.
 */
test('wizard free sem worktree → sidebar → pane running → tasks vazio e read-only', async () => {
  const userDataDir = mkdtempSync(join(tmpdir(), 'maestro-e2e-'))
  const proj = mkdtempSync(join(tmpdir(), 'maestro-proj-'))

  const app = await electron.launch({ args: ['.', `--user-data-dir=${userDataDir}`] })
  await app.evaluate(async ({ dialog }, dir) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [dir] })
  }, proj)
  const win = await app.firstWindow()
  await win.waitForSelector('text=Queen', { timeout: 20_000 })

  // abre projeto (necessário para mission:create)
  await win.getByRole('button', { name: 'Abrir projeto ▾' }).click()
  await win.getByRole('button', { name: 'Abrir pasta…' }).click()
  await expect(win.getByText('Missões')).toBeVisible({ timeout: 10_000 })

  // + Nova Missão → wizard 3 passos (free, sem worktree)
  await win.getByRole('button', { name: '+ Nova Missão' }).click()
  await expect(win.getByTestId('mission-wizard')).toBeVisible()
  await expect(win.getByTestId('wizard-step-mode')).toBeVisible()
  // modo free já é o default; confirma e avança
  await win.getByTestId('mode-free').click()
  await win.getByRole('button', { name: 'Continuar' }).click()

  await expect(win.getByTestId('wizard-step-intake')).toBeVisible()
  await win.getByTestId('mission-name').fill('fix-auth-e2e')
  await win.getByTestId('mission-intake').fill('briefing e2e')
  await win.getByRole('button', { name: 'Continuar' }).click()

  await expect(win.getByTestId('wizard-step-worktree')).toBeVisible()
  // sem repo git → worktree desabilitado; criar sem isolar
  const wt = win.getByTestId('use-worktree')
  await expect(wt).toBeDisabled()
  await win.getByTestId('create-mission').click()

  // missão na sidebar com dot draft
  await expect(win.getByText('fix-auth-e2e')).toBeVisible({ timeout: 10_000 })
  await expect(win.locator('[data-status="draft"]').first()).toBeVisible()

  // abrir pane com a missão ativa (wizard já setActive) → draft→running
  await win.getByRole('button', { name: '+ terminal' }).click()
  await win.getByRole('button', { name: /shell/ }).first().click()
  await expect(win.locator('.xterm-screen')).toHaveCount(1)
  await expect(win.locator('[data-status="running"]').first()).toBeVisible({ timeout: 10_000 })

  // painel Tasks: vazio + read-only
  await win.getByRole('button', { name: 'Tasks', exact: true }).click()
  await expect(win.getByTestId('tasks-panel')).toBeVisible()
  await expect(win.getByTestId('tasks-board')).toBeVisible()
  await expect(win.getByTestId('tasks-count-todo')).toHaveTextContent('0')
  await expect(win.getByTestId('tasks-count-doing')).toHaveTextContent('0')
  await expect(win.getByTestId('tasks-count-done')).toHaveTextContent('0')
  await expect(win.getByText('só os agentes movem os itens')).toBeVisible()

  const board = win.getByTestId('tasks-board')
  await expect(board.locator('button')).toHaveCount(0)
  await expect(board.locator('input')).toHaveCount(0)
  await expect(board.locator('textarea')).toHaveCount(0)

  await app.close()
})
