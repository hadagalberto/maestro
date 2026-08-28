import type { Page } from '@playwright/test'

/**
 * Âncora de boot dos e2e: espera a barra principal responder.
 * Usa "Config" (botão do cockpit) — estável desde que a fileira foi enxugada
 * para Git/Arquivos/Orquestração/Config. Antes era "Queen", que virou item da
 * sidebar do cockpit e deixou de existir na tela inicial.
 */
export async function waitBoot(win: Page, timeout = 20_000): Promise<void> {
  await win.waitForSelector('text=Config', { timeout })
}

/**
 * Abre o cockpit de configurações e navega até uma seção da sidebar.
 * ids: geral | providers | media | harness | agentes | skills | marketplace |
 *      receitas | catalogos | historico | tasks | pins | memoria | discussoes | queen
 */
export async function openCockpit(win: Page, section: string): Promise<void> {
  await win.getByRole('button', { name: 'Config', exact: true }).click()
  await win.locator(`[data-testid="cockpit-nav-${section}"]`).click()
}
