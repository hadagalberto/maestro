import { expect, type Page } from '@playwright/test'
import { test } from './app'
import { existsSync, mkdtempSync, readdirSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

async function addShell(win: Page) {
  await win.getByRole('button', { name: '+ terminal' }).click()
  await win.getByRole('button', { name: /shell/ }).first().click()
}

test('grid dinâmico mostra 5 panes; maximizar/restaurar', async ({ launchApp }) => {
  const userDataDir = mkdtempSync(join(tmpdir(), 'maestro-grid-'))
  const app = await launchApp(userDataDir)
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

})

test('restore de sessão: pane e scrollback sobrevivem ao restart', async ({ launchApp }) => {
  const userDataDir = mkdtempSync(join(tmpdir(), 'maestro-grid-'))
  const app = await launchApp(userDataDir)
  const win = await app.firstWindow()

  await addShell(win)
  const term = win.locator('.xterm-screen').first()
  await term.click()
  await expect(win.locator('.xterm-rows')).toContainText(/PS |\$|>/, { timeout: 20_000 })
  await win.keyboard.type('echo MARCADOR-F1\r')
  await expect(win.locator('.xterm-rows')).toContainText('MARCADOR-F1', { timeout: 20_000 })
  const scrollback = join(userDataDir, 'scrollback')
  await expect.poll(() => existsSync(scrollback) && readdirSync(scrollback)
    .filter((file) => file.endsWith('.txt') && !file.endsWith('.tmp.txt'))
    .some((file) => readFileSync(join(scrollback, file), 'utf8').includes('MARCADOR-F1')),
  { timeout: 25_000 }).toBe(true)
  await app.close()

  // relança com o MESMO user-data-dir → pane recriado + scrollback restaurado
  const app2 = await launchApp(userDataDir)
  const win2 = await app2.firstWindow()
  await expect(win2.locator('.xterm-screen')).toHaveCount(1)
  await expect(win2.locator('.xterm-rows')).toContainText('MARCADOR-F1', { timeout: 20_000 })

})

test('hibernar preserva scrollback; acordar restaura o buffer', async ({ launchApp }) => {
  const userDataDir = mkdtempSync(join(tmpdir(), 'maestro-grid-'))
  const app = await launchApp(userDataDir)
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

})
