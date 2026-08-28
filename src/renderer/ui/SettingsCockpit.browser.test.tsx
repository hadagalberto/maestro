import { render } from 'vitest-browser-react'
import { expect, test, vi, beforeEach } from 'vitest'
import { SettingsCockpit } from './SettingsCockpit'
import { useSettings } from '../store/settingsStore'
import { DEFAULT_CONFIG } from '@shared/types'

// Mock genérico o suficiente pra montar qualquer uma das 15 seções sem estourar — cada
// seção usa embedded=true (sem UI própria de erro/backdrop), então um invoke que nunca
// resolve na forma certa quebraria o render (ex.: catalog:search precisa de {items, stale}).
function invokeFor(ch: string): unknown {
  switch (ch) {
    case 'catalog:search': return { items: [], stale: false }
    case 'profiles:getGlobal': return {}
    case 'queen:info': return { running: false }
    case 'notes:get': return ''
    default: return []
  }
}

beforeEach(() => {
  ;(window as unknown as { term: unknown }).term = {
    invoke: vi.fn().mockImplementation((ch: string) => Promise.resolve(invokeFor(ch))),
    onSkillsChanged: vi.fn().mockReturnValue(() => {}),
    onHistoryChanged: vi.fn().mockReturnValue(() => {}),
    onRecipesChanged: vi.fn().mockReturnValue(() => {}),
    onCronChanged: vi.fn().mockReturnValue(() => {}),
    onMissionsChanged: vi.fn().mockReturnValue(() => {}),
  }
  useSettings.setState({ settings: { ...DEFAULT_CONFIG.settings } })
})

test('renderiza com Geral ativo por padrão e lista os grupos da sidebar', async () => {
  const screen = await render(<SettingsCockpit onClose={() => {}} />)
  await expect.element(screen.getByTestId('settings-cockpit')).toBeVisible()
  await expect.element(screen.getByText('Setup', { exact: true })).toBeVisible()
  await expect.element(screen.getByText('Catálogo', { exact: true })).toBeVisible()
  await expect.element(screen.getByText('Dados', { exact: true })).toBeVisible()
  await expect.element(screen.getByText('Avançado', { exact: true })).toBeVisible()
  await expect.element(screen.getByTestId('settings-panel')).toBeVisible()
})

test('trocar de seção ao clicar na sidebar troca o conteúdo', async () => {
  const screen = await render(<SettingsCockpit onClose={() => {}} />)
  await expect.element(screen.getByTestId('settings-panel')).toBeVisible()
  await screen.getByTestId('cockpit-nav-providers').click()
  await expect.element(screen.getByTestId('providers-panel')).toBeVisible()
  await expect.element(screen.getByTestId('settings-panel')).not.toBeInTheDocument()
})

test('painéis embutidos não têm botão de fechar próprio (só o × do cockpit)', async () => {
  const screen = await render(<SettingsCockpit onClose={() => {}} />)
  await screen.getByTestId('cockpit-nav-providers').click()
  await expect.element(screen.getByTestId('providers-panel')).toBeVisible()
  await expect.element(screen.getByRole('button', { name: 'fechar', exact: true })).not.toBeInTheDocument()
})

test('fecha pelo botão ×', async () => {
  const onClose = vi.fn()
  const screen = await render(<SettingsCockpit onClose={onClose} />)
  await screen.getByTestId('cockpit-close').click()
  expect(onClose).toHaveBeenCalled()
})

test('abre direto na seção indicada por initialSection', async () => {
  const screen = await render(<SettingsCockpit onClose={() => {}} initialSection="queen" />)
  await expect.element(screen.getByTestId('queen-panel')).toBeVisible()
  await expect.element(screen.getByTestId('settings-panel')).not.toBeInTheDocument()
})

test('item "Harness por task" (Setup) abre a tela própria, não o SettingsPanel', async () => {
  const screen = await render(<SettingsCockpit onClose={() => {}} initialSection="providers" />)
  await expect.element(screen.getByTestId('providers-panel')).toBeVisible()
  await screen.getByTestId('cockpit-nav-harness').click()
  await expect.element(screen.getByTestId('task-harness-panel')).toBeVisible()
  await expect.element(screen.getByTestId('settings-panel')).not.toBeInTheDocument()
})
