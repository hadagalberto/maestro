import { test, expect, _electron as electron } from '@playwright/test'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

/**
 * F4 §7 — wizard modo squad cria a Missão {mode:'squad'} com roster e spawna 1 pane
 * maestro (role orchestrator) no grid, com o dot da missão na sidebar. O handoff real de
 * uma CLL é manual (fora do e2e, como a conexão de CLI no spec da Queen).
 */
test('wizard squad → 1 pane maestro no grid + dot da missão na sidebar', async () => {
  const userDataDir = mkdtempSync(join(tmpdir(), 'maestro-e2e-'))
  const proj = mkdtempSync(join(tmpdir(), 'maestro-proj-'))
  // maestro.yml com um agente role orchestrator (o maestro) + um executor (o roster)
  // comando por-plataforma p/ o teste rodar tanto em win32 quanto em runners POSIX
  const cmd = process.platform === 'win32' ? 'powershell.exe' : 'bash'
  writeFileSync(
    join(proj, 'maestro.yml'),
    [
      'version: 1',
      'profiles:',
      '  maestro:',
      '    name: Maestro',
      `    command: ${cmd}`,
      '    args: []',
      '    role: orchestrator',
      '    color: "#d29922"',
      '  coder:',
      '    name: Coder',
      `    command: ${cmd}`,
      '    args: []',
      '    role: executor',
      '    color: "#3fb950"',
      '',
    ].join('\n'),
  )

  const app = await electron.launch({ args: ['.', `--user-data-dir=${userDataDir}`] })
  await app.evaluate(async ({ dialog }, dir) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [dir] })
  }, proj)
  const win = await app.firstWindow()
  await win.waitForSelector('text=Queen', { timeout: 20_000 })

  await win.getByRole('button', { name: 'Abrir projeto ▾' }).click()
  await win.getByRole('button', { name: 'Abrir pasta…' }).click()
  await expect(win.getByText('Missões')).toBeVisible({ timeout: 10_000 })

  // confia no projeto se o banner aparecer (maestro.yml → origin project)
  const trustBtn = win.getByRole('button', { name: /Confiar/ })
  if (await trustBtn.count()) await trustBtn.first().click().catch(() => {})

  // + Nova Missão → modo Squad
  await win.getByRole('button', { name: '+ Nova Missão' }).click()
  await expect(win.getByTestId('mission-wizard')).toBeVisible()
  await win.getByTestId('mode-squad').click()
  await win.getByRole('button', { name: 'Continuar' }).click()

  // passo 2: nome + maestro + roster
  await expect(win.getByTestId('squad-config')).toBeVisible()
  await win.getByTestId('mission-name').fill('squad-e2e')
  await win.getByTestId('maestro-select').selectOption({ label: 'Maestro' })
  await win.getByTestId('roster-chip-coder').click()
  await win.getByRole('button', { name: 'Continuar' }).click()

  // passo 3: criar
  await expect(win.getByTestId('wizard-step-worktree')).toBeVisible()
  await win.getByTestId('create-mission').click()

  // missão na sidebar com dot; 1 pane maestro no grid
  await expect(win.getByText('squad-e2e')).toBeVisible({ timeout: 10_000 })
  await expect(win.locator('.xterm-screen')).toHaveCount(1, { timeout: 15_000 })
  // attachPane promoveu draft→running
  await expect(win.locator('[data-status="running"]').first()).toBeVisible({ timeout: 10_000 })

  await app.close()
})
