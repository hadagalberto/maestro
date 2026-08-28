import { test, expect, _electron as electron } from '@playwright/test'
import { mkdtempSync, mkdirSync, copyFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

test('abre projeto, modo restrito, confia, perfil shell roda', async () => {
  const userDataDir = mkdtempSync(join(tmpdir(), 'maestro-e2e-'))
  // monta um projeto temporário com maestro.yml
  const proj = mkdtempSync(join(tmpdir(), 'maestro-proj-'))
  copyFileSync(join(process.cwd(), 'e2e/fixtures/sample/maestro.yml'), join(proj, 'maestro.yml'))

  const app = await electron.launch({ args: ['.', `--user-data-dir=${userDataDir}`] })
  // stub do diálogo de pasta para retornar o projeto temporário
  await app.evaluate(async ({ dialog }, dir) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [dir] })
  }, proj)
  const win = await app.firstWindow()
  await win.waitForSelector('text=Config', { timeout: 20000 })

  // abre projeto
  await win.getByRole('button', { name: 'Abrir projeto ▾' }).click()
  await win.getByRole('button', { name: 'Abrir pasta…' }).click()

  // modo restrito aparece (projeto define perfil que executa)
  await expect(win.getByText(/Modo Restrito/)).toBeVisible({ timeout: 10000 })
  // confia
  await win.getByRole('button', { name: 'Confiar', exact: true }).click()
  await expect(win.getByText(/Modo Restrito/)).toHaveCount(0)

  // abre um terminal via picker (preset shell, sempre válido)
  // defaultProfile no maestro.yml → Toolbar renderiza "+ shell" + botão de trocar perfil
  await win.getByRole('button', { name: 'escolher outro perfil' }).click()
  await win.getByRole('button', { name: /shell/ }).first().click()
  await expect(win.locator('.xterm-screen')).toHaveCount(1)
  const term = win.locator('.xterm-screen').first()
  await term.click()
  await expect(win.locator('.xterm-rows')).toContainText(/\$|>|PS /, { timeout: 20000 })
  await win.keyboard.type('echo MAESTROOK\r')
  await expect(win.locator('.xterm-rows')).toContainText('MAESTROOK', { timeout: 20000 })
  await app.close()
})

// F3 §7 — catálogo via Toolbar "Agentes" (substitui o botão flutuante "perfis globais")
test('catálogo Agentes: presets com badge, cria global com role e aparece no picker', async () => {
  const userDataDir = mkdtempSync(join(tmpdir(), 'maestro-e2e-agents-'))
  const app = await electron.launch({ args: ['.', `--user-data-dir=${userDataDir}`] })
  const errors: string[] = []
  const win = await app.firstWindow()
  win.on('pageerror', (e) => errors.push(e.message))
  await win.waitForSelector('text=Config', { timeout: 20000 })

  // Toolbar → Agentes (entrada movida do botão flutuante do App)
  await win.getByRole('button', { name: 'Agentes' }).click()
  await expect(win.getByText('Agentes').first()).toBeVisible({ timeout: 10000 })

  // presets aparecem com badge de fonte
  await expect(win.getByTestId('source-shell')).toHaveText('preset')
  await expect(win.getByText('shell').first()).toBeVisible()

  // criar agente global com role
  await win.getByRole('button', { name: '+ novo' }).click()
  await expect(win.getByTestId('agent-form')).toBeVisible()
  await win.getByLabel('id').fill('scout-node')
  await win.getByLabel('command').fill('node')
  await win.getByLabel('role').selectOption('scout')
  await win.getByRole('button', { name: 'salvar' }).click()
  await expect(win.getByText('scout-node')).toBeVisible({ timeout: 10000 })
  await expect(win.getByTestId('role-scout-node')).toHaveText('scout')
  await expect(win.getByTestId('source-scout-node')).toHaveText('global')

  // fecha catálogo e confere badge de role no ProfilePicker
  await win.getByRole('button', { name: 'fechar' }).click()
  await win.getByRole('button', { name: '+ terminal' }).click()
  await expect(win.getByTestId('picker-role-scout-node')).toHaveText('scout')
  await expect(win.getByRole('button', { name: /scout-node/ })).toBeVisible()

  expect(errors.join('\n')).not.toMatch(/Minified React error|Maximum update depth/)
  await app.close()
})
