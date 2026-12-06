import { expect } from '@playwright/test'
import { test } from './app'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { runGit } from '../test-support/git'

test('git panel mostra arquivo alterado do projeto', async ({ launchApp }) => {
  const userDataDir = mkdtempSync(join(tmpdir(), 'maestro-e2e-'))
  const proj = mkdtempSync(join(tmpdir(), 'maestro-proj-'))
  runGit(proj, 'init', '-q')
  writeFileSync(join(proj, 'README.md'), '# hi\n')

  const app = await launchApp(userDataDir)
  await app.evaluate(async ({ dialog }, dir) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [dir] }) }, proj)
  const win = await app.firstWindow()
  await win.waitForSelector('text=Config', { timeout: 20000 })
  await win.getByRole('button', { name: 'Abrir projeto ▾' }).click()
  await win.getByRole('button', { name: 'Abrir pasta…' }).click()
  await win.getByRole('button', { name: 'Git', exact: true }).click()
  await expect(win.getByText('README.md')).toBeVisible({ timeout: 10000 })
})
