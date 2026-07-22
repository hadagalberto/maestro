import { test, expect, _electron as electron, type Page } from '@playwright/test'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// userData isolado por run (panes persistidos em electron-store não podem vazar
// entre execuções). Alguns testes relançam com O MESMO dir para exercitar restore.
async function launch(userDataDir: string) {
  const app = await electron.launch({ args: ['.', `--user-data-dir=${userDataDir}`] })
  await app.evaluate(async ({ dialog }) => { dialog.showOpenDialog = async () => ({ canceled: true, filePaths: [] }) })
  return app
}

async function addShell(win: Page) {
  await win.getByRole('button', { name: '+ terminal' }).click()
  await win.getByRole('button', { name: /shell/ }).first().click()
}

test('grid dinâmico mostra 5 panes; maximizar/restaurar', async () => {
  const userDataDir = mkdtempSync(join(tmpdir(), 'maestro-grid-'))
  const app = await launch(userDataDir)
  const win = await app.firstWindow()

  for (let i = 0; i < 5; i++) await addShell(win)
  await expect(win.locator('.xterm-screen')).toHaveCount(5)
  await expect(win.locator('.xterm-screen:visible')).toHaveCount(5)

  // maximiza o primeiro pane → só 1 visível; os demais seguem montados (hidden)
  await win.getByTitle('maximizar').first().click()
  await expect(win.locator('.xterm-screen:visible')).toHaveCount(1)
  await expect(win.locator('.xterm-screen')).toHaveCount(5) // ainda montados
  // restaura
  await win.getByTitle('restaurar').first().click()
  await expect(win.locator('.xterm-screen:visible')).toHaveCount(5)

  await app.close()
})

test('restore de sessão: pane e scrollback sobrevivem ao restart', async () => {
  const userDataDir = mkdtempSync(join(tmpdir(), 'maestro-grid-'))
  const app = await launch(userDataDir)
  const win = await app.firstWindow()

  await addShell(win)
  const term = win.locator('.xterm-screen').first()
  await term.click()
  await expect(win.locator('.xterm-rows')).toContainText(/PS |\$|>/, { timeout: 20_000 })
  await win.keyboard.type('echo MARCADOR-F1\r')
  await expect(win.locator('.xterm-rows')).toContainText('MARCADOR-F1', { timeout: 20_000 })
  // aguarda o autosave persistir o scrollback antes de fechar. O piso de 15s entre
  // writes (§4.8.3) pode empurrar o save do MARCADOR-F1 para ~15s após o primeiro
  // write disparado pelo banner do shell; 7s era insuficiente e app.close() não roda
  // cleanups do renderer de forma confiável. 16s cobre o piso com folga.
  await win.waitForTimeout(16_000)
  await app.close()

  // relança com o MESMO user-data-dir → pane recriado + scrollback restaurado
  const app2 = await launch(userDataDir)
  const win2 = await app2.firstWindow()
  await expect(win2.locator('.xterm-screen')).toHaveCount(1)
  await expect(win2.locator('.xterm-rows')).toContainText('MARCADOR-F1', { timeout: 20_000 })

  await app2.close()
})

test('hibernar preserva scrollback; acordar restaura o buffer', async () => {
  const userDataDir = mkdtempSync(join(tmpdir(), 'maestro-grid-'))
  const app = await launch(userDataDir)
  const win = await app.firstWindow()

  await addShell(win)
  const term = win.locator('.xterm-screen').first()
  await term.click()
  await expect(win.locator('.xterm-rows')).toContainText(/PS |\$|>/, { timeout: 20_000 })
  await win.keyboard.type('echo MARCADOR-F1\r')
  await expect(win.locator('.xterm-rows')).toContainText('MARCADOR-F1', { timeout: 20_000 })
  // hibernar desmonta o TerminalPane dentro do app vivo; o save do cleanup roda de
  // forma confiável, sem depender do autosave — por isso não há waitForTimeout aqui.

  // hibernar → placeholder visível, terminal desmontado
  await win.getByTitle('hibernar').first().click()
  await expect(win.getByText('hibernado — scrollback preservado')).toBeVisible()
  await expect(win.locator('.xterm-screen')).toHaveCount(0)

  // acordar → terminal remonta e o buffer antigo reaparece
  await win.getByRole('button', { name: /Acordar/ }).click()
  await expect(win.locator('.xterm-screen')).toHaveCount(1)
  await expect(win.locator('.xterm-rows')).toContainText('MARCADOR-F1', { timeout: 20_000 })

  await app.close()
})
