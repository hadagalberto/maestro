import { expect } from '@playwright/test'
import { test } from './app'
import { openCockpit } from './cockpit'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { runGit } from '../test-support/git'

test('adiciona um fato de memória e ele aparece', async ({ launchApp }) => {
  const userDataDir = mkdtempSync(join(tmpdir(), 'maestro-e2e-'))
  const proj = mkdtempSync(join(tmpdir(), 'maestro-proj-'))
  runGit(proj, 'init', '-q')

  const app = await launchApp(userDataDir)
  await app.evaluate(async ({ dialog }, dir) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [dir] }) }, proj)
  const win = await app.firstWindow()
  await win.waitForSelector('text=Config', { timeout: 20000 })
  await win.getByRole('button', { name: 'Abrir projeto ▾' }).click()
  await win.getByRole('button', { name: 'Abrir pasta…' }).click()
  await openCockpit(win, 'memoria')
  await win.getByPlaceholder('+ fato').fill('deploy via Coolify')
  await win.getByRole('button', { name: 'add', exact: true }).click()
  await expect(win.getByText('deploy via Coolify')).toBeVisible({ timeout: 10000 })
})
