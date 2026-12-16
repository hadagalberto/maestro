import { expect } from '@playwright/test'
import { test } from './app'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'

test('trocar de projeto com terminal aberto → pergunta e fecha os antigos', async ({ launchApp }) => {
  const userDataDir = mkdtempSync(join(tmpdir(), 'maestro-e2e-sw-'))
  const projA = mkdtempSync(join(tmpdir(), 'maestro-projA-'))
  const projB = mkdtempSync(join(tmpdir(), 'maestro-projB-'))

  const app = await launchApp(userDataDir)
  // showOpenDialog retorna A na 1ª chamada, B na 2ª
  await app.evaluate(async ({ dialog }, [a, b]) => {
    let n = 0
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [n++ === 0 ? a : b] })
  }, [projA, projB])
  const win = await app.firstWindow()
  await win.waitForSelector('text=Config', { timeout: 20000 })

  // abre projeto A
  await win.getByRole('button', { name: /▾/ }).click()
  await win.getByRole('button', { name: 'Abrir pasta…' }).click()
  await win.waitForTimeout(300)

  // abre um terminal (preset shell)
  await win.getByRole('button', { name: '+ terminal' }).click()
  await win.getByRole('button', { name: /shell/ }).first().click()
  await expect(win.locator('.xterm-screen')).toHaveCount(1)

  // troca para o projeto B → diálogo aparece
  await win.getByRole('button', { name: /▾/ }).click()
  await win.getByRole('button', { name: 'Abrir pasta…' }).click()
  await expect(win.getByText('Projeto alterado')).toBeVisible({ timeout: 10000 })

  // Fechar → terminal antigo some
  await win.getByRole('button', { name: 'Fechar', exact: true }).click()
  await expect(win.locator('.xterm-screen')).toHaveCount(0)
})

test('uma segunda invocação de maestro troca o projeto na janela existente', async ({ launchApp }) => {
  const userData = mkdtempSync(join(tmpdir(), 'maestro-e2e-launch-'))
  const project = mkdtempSync(join(tmpdir(), 'maestro-launch-project-'))
  const app = await launchApp(userData)
  try {
    const window = await app.firstWindow()
    await expect(window.getByRole('button', { name: /Abrir projeto/ })).toBeVisible()

    // Simula a notificação de uma segunda instância sem criar outro processo Electron.
    await app.evaluate(({ app }, path) => {
      app.emit('second-instance', {}, ['electron', '.', path], path, {})
    }, project)

    await expect(window.getByRole('button').filter({ hasText: basename(project) })).toBeVisible()
    expect(app.windows()).toHaveLength(1)
  } finally {
    await app.close()
    rmSync(project, { recursive: true, force: true })
    rmSync(userData, { recursive: true, force: true, maxRetries: 3 })
  }
})
