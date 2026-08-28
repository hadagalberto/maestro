import { test, expect, _electron as electron } from '@playwright/test'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

/**
 * F8 §7 — app sobe → botão "Receitas" → painel lista as 3 receitas da casa. Disparo real
 * por relógio fica fora do e2e (coberto pelo unit de cronService com driver fake).
 */
test('painel Receitas mostra as 3 receitas da casa', async () => {
  const userDataDir = mkdtempSync(join(tmpdir(), 'maestro-e2e-'))

  const app = await electron.launch({ args: ['.', `--user-data-dir=${userDataDir}`] })
  const win = await app.firstWindow()
  await win.waitForSelector('text=Config', { timeout: 20_000 })

  await win.getByRole('button', { name: 'Receitas', exact: true }).click()
  await expect(win.getByTestId('recipes-panel')).toBeVisible()

  for (const id of ['builtin-site-factory', 'builtin-auditoria-seguranca', 'builtin-autopilot']) {
    await expect(win.getByTestId(`recipe-${id}`)).toBeVisible({ timeout: 10_000 })
    await expect(win.getByTestId(`badge-builtin-${id}`)).toContainText('da casa')
  }

  await app.close()
})
