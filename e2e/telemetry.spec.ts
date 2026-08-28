import { test, expect, _electron as electron } from '@playwright/test'
import { mkdtempSync, mkdirSync, copyFileSync, writeFileSync, chmodSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// F7 §7 — e2e da telemetria de custo/tokens.

test('shell: badge de estimativa (~N out) aparece sem depender de CLI de IA', async () => {
  const userDataDir = mkdtempSync(join(tmpdir(), 'maestro-e2e-telemetry-'))
  const app = await electron.launch({ args: ['.', `--user-data-dir=${userDataDir}`] })
  await app.evaluate(async ({ dialog }) => {
    dialog.showOpenDialog = async () => ({ canceled: true, filePaths: [] })
  })
  const win = await app.firstWindow()

  await win.getByRole('button', { name: '+ terminal' }).click()
  await win.getByRole('button', { name: /shell/ }).first().click()
  await expect(win.locator('.xterm-screen')).toHaveCount(1)
  const term = win.locator('.xterm-screen').first()
  await term.click()
  await expect(win.locator('.xterm-rows')).toContainText(/PS |\$|>/, { timeout: 20_000 })

  await win.keyboard.type('echo TELEMETRYOK\r')
  await expect(win.locator('.xterm-rows')).toContainText('TELEMETRYOK', { timeout: 20_000 })

  // cliKind 'other' (shell) → source 'estimate' desde o 1º poll (2s) — sem grace.
  // A telemetria virou chips separados (tele-estimate/cost/in/out): asserção por testid,
  // não por texto corrido. Dual-mount (PaneFrame + AgentTreeView) → .first().
  await expect(win.locator('[data-testid="tele-estimate"]').first()).toBeVisible({ timeout: 10_000 })

  await app.close()
})

// Marcado slow (Playwright triplica o timeout) — correlação depende de 2 hits em polls de
// 2s + escrita real em disco pela fixture; instável em CI sob carga (§7, "opcional se
// instável no CI").
test('fixture "fake claude": badge com $ aparece após bind + parse do session file', async () => {
  test.slow()
  const userDataDir = mkdtempSync(join(tmpdir(), 'maestro-e2e-telemetry-'))
  const proj = mkdtempSync(join(tmpdir(), 'maestro-proj-telemetry-'))
  const claudeRoot = mkdtempSync(join(tmpdir(), 'maestro-claude-root-'))
  copyFileSync(join(process.cwd(), 'e2e/fixtures/telemetry/fake-claude.js'), join(proj, 'fake-claude.js'))
  // Launcher por plataforma: claude.cmd (batch) não executa no Linux do CI, então no POSIX
  // usamos o par 'claude' (sh). Nos dois casos o basename começa com 'claude', que é o que
  // faz cliKindOf classificar como 'claude' sem depender (nem colidir) com o claude do PATH.
  const launcher = process.platform === 'win32' ? 'claude.cmd' : 'claude'
  const claudeCmdPath = join(proj, launcher)
  copyFileSync(join(process.cwd(), 'e2e/fixtures/telemetry', launcher), claudeCmdPath)
  if (process.platform !== 'win32') chmodSync(claudeCmdPath, 0o755)
  writeFileSync(
    join(proj, 'maestro.yml'),
    `version: 1\nprofiles:\n  fakeclaude:\n    name: FakeClaude\n    command: '${claudeCmdPath}'\n`,
  )
  mkdirSync(claudeRoot, { recursive: true })

  const app = await electron.launch({
    args: ['.', `--user-data-dir=${userDataDir}`],
    env: { ...process.env, MAESTRO_TELEMETRY_CLAUDE_ROOT: claudeRoot },
  })
  await app.evaluate(async ({ dialog }, dir) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [dir] })
  }, proj)
  const win = await app.firstWindow()
  await win.waitForSelector('text=Config', { timeout: 20_000 })

  await win.getByRole('button', { name: 'Abrir projeto ▾' }).click()
  await win.getByRole('button', { name: 'Abrir pasta…' }).click()
  await win.getByText(/Modo Restrito/).waitFor({ timeout: 10_000 })
  await win.getByRole('button', { name: 'Confiar', exact: true }).click()
  await expect(win.getByText(/Modo Restrito/)).toHaveCount(0)

  await win.getByRole('button', { name: '+ terminal' }).click()
  await win.getByRole('button', { name: 'FakeClaude' }).click()
  await expect(win.locator('.xterm-screen')).toHaveCount(1)

  // bind (2 hits, poll de 2s) + re-parse do byte 0 → badge com custo (modelo na tabela).
  // Parse do session file → chip de custo (tele-cost) aparece ao lado dos de tokens.
  // Chips separados desde o redesign; .first() por causa do dual-mount.
  await expect(
    win.locator('[data-testid="tele-cost"]').first(),
  ).toBeVisible({ timeout: 30_000 })

  await app.close()
})
