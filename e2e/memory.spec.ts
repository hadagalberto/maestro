import { test, expect, _electron as electron } from '@playwright/test'
import { openCockpit } from './cockpit'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import which from 'which'

const git = which.sync('git', { nothrow: true })
test.skip(!git, 'git required')
test('adiciona um fato de memória e ele aparece', async () => {
  const userDataDir = mkdtempSync(join(tmpdir(), 'maestro-e2e-'))
  const proj = mkdtempSync(join(tmpdir(), 'maestro-proj-'))
  execFileSync(git!, ['init', '-q'], { cwd: proj })

  const app = await electron.launch({ args: ['.', `--user-data-dir=${userDataDir}`] })
  await app.evaluate(async ({ dialog }, dir) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [dir] }) }, proj)
  const win = await app.firstWindow()
  await win.waitForSelector('text=Config', { timeout: 20000 })
  await win.getByRole('button', { name: 'Abrir projeto ▾' }).click()
  await win.getByRole('button', { name: 'Abrir pasta…' }).click()
  await openCockpit(win, 'memoria')
  await win.getByPlaceholder('+ fato').fill('deploy via Coolify')
  await win.getByRole('button', { name: 'add', exact: true }).click()
  await expect(win.getByText('deploy via Coolify')).toBeVisible({ timeout: 10000 })
  await app.close()
})
