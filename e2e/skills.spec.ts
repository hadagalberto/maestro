import { test, expect, _electron as electron } from '@playwright/test'
import { openCockpit } from './cockpit'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

/**
 * F5 §7 — app sobe com HOME/USERPROFILE apontando para um dir temporário (sem
 * ~/.claude/skills prévio); o boot roda seedRoleSkills e cria as 4 role skills lá dentro.
 * Abrir o painel Skills → aba Instaladas confirma seed + scan + UI, sem reiniciar nada.
 * Instalação real do registry fica fora do e2e (coberta por unit/integration com fetch fake).
 */
test('painel Skills mostra as 4 role skills seedadas no boot', async () => {
  const home = mkdtempSync(join(tmpdir(), 'maestro-e2e-home-'))
  const userDataDir = mkdtempSync(join(tmpdir(), 'maestro-e2e-'))

  const app = await electron.launch({
    args: ['.', `--user-data-dir=${userDataDir}`],
    env: { ...process.env, HOME: home, USERPROFILE: home },
  })
  const win = await app.firstWindow()
  await win.waitForSelector('text=Config', { timeout: 20_000 })

  await openCockpit(win, 'skills')
  await expect(win.getByTestId('skills-panel')).toBeVisible()

  for (const id of [
    'maestro-role-orchestrator',
    'maestro-role-executor',
    'maestro-role-scout',
    'maestro-role-reviewer',
  ]) {
    await expect(win.getByTestId(`skill-${id}`)).toBeVisible({ timeout: 10_000 })
    // seed é sempre managed pelo Maestro (marker) em escopo user/claude
    await expect(win.getByTestId(`badge-${id}-claude`)).toContainText('managed')
  }

  await app.close()
})
