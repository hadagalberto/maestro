import { test, expect, _electron as electron } from '@playwright/test'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

test('settings: mudar fontSize persiste após reiniciar o app', async () => {
  const userDataDir = mkdtempSync(join(tmpdir(), 'hiveterm-e2e-'))

  // 1ª sessão: muda o fontSize para 15 e salva
  const app1 = await electron.launch({ args: ['.', `--user-data-dir=${userDataDir}`] })
  const win1 = await app1.firstWindow()
  await win1.getByRole('button', { name: '⚙ Settings' }).click()
  const size1 = win1.getByLabel('fontSize')
  await expect(size1).toBeVisible()
  await size1.fill('15')
  await win1.getByRole('button', { name: 'salvar' }).click()
  await app1.close()

  // 2ª sessão (mesmo userData): o valor persistiu no modal
  const app2 = await electron.launch({ args: ['.', `--user-data-dir=${userDataDir}`] })
  const win2 = await app2.firstWindow()
  await win2.getByRole('button', { name: '⚙ Settings' }).click()
  await expect(win2.getByLabel('fontSize')).toHaveValue('15')
  await app2.close()
})
