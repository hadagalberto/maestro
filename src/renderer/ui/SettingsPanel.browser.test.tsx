import { render } from 'vitest-browser-react'
import { expect, test, vi, beforeEach } from 'vitest'
import { SettingsPanel } from './SettingsPanel'
import { useSettings } from '../store/settingsStore'
import { DEFAULT_CONFIG } from '@shared/types'

let invoke: ReturnType<typeof vi.fn>

beforeEach(() => {
  invoke = vi.fn().mockResolvedValue(undefined)
  ;(window as unknown as { term: unknown }).term = { invoke }
  useSettings.setState({ settings: { ...DEFAULT_CONFIG.settings } })
})

test('mudar fontSize → config:set com patch parcial e store atualizado', async () => {
  const screen = await render(<SettingsPanel onClose={() => {}} />)
  await screen.getByLabelText('fontSize').fill('15')
  await screen.getByRole('button', { name: 'salvar' }).click()
  const call = invoke.mock.calls.find((c) => c[0] === 'config:set')
  expect(call).toBeTruthy()
  expect(call![1].patch.settings.fontSize).toBe(15)
  expect(useSettings.getState().settings.fontSize).toBe(15)
})

test('fontSize fora do range é clampado (8–32)', async () => {
  const screen = await render(<SettingsPanel onClose={() => {}} />)
  await screen.getByLabelText('fontSize').fill('99')
  await screen.getByRole('button', { name: 'salvar' }).click()
  const call = invoke.mock.calls.find((c) => c[0] === 'config:set')
  expect(call![1].patch.settings.fontSize).toBe(32)
})

test('trocar o tema envia theme no patch', async () => {
  const screen = await render(<SettingsPanel onClose={() => {}} />)
  await screen.getByLabelText('theme').selectOptions('light')
  await screen.getByRole('button', { name: 'salvar' }).click()
  const call = invoke.mock.calls.find((c) => c[0] === 'config:set')
  expect(call![1].patch.settings.theme).toBe('light')
})

test('salvar registryUrl envia a URL no patch (P1)', async () => {
  const screen = await render(<SettingsPanel onClose={() => {}} />)
  await screen.getByLabelText('registryUrl').fill('https://example.com/mirror')
  await screen.getByRole('button', { name: 'salvar' }).click()
  const call = invoke.mock.calls.find((c) => c[0] === 'config:set')
  expect(call![1].patch.settings.registryUrl).toBe('https://example.com/mirror')
  expect(useSettings.getState().settings.registryUrl).toBe('https://example.com/mirror')
})

test('limpar registryUrl envia string vazia (volta ao default no main)', async () => {
  useSettings.setState({ settings: { ...DEFAULT_CONFIG.settings, registryUrl: 'https://example.com/mirror' } })
  const screen = await render(<SettingsPanel onClose={() => {}} />)
  await screen.getByLabelText('registryUrl').fill('')
  await screen.getByRole('button', { name: 'salvar' }).click()
  const call = invoke.mock.calls.find((c) => c[0] === 'config:set')
  expect(call![1].patch.settings.registryUrl).toBe('')
})

test('desmarcar telemetria envia telemetry: false no patch', async () => {
  const screen = await render(<SettingsPanel onClose={() => {}} />)
  await screen.getByLabelText('telemetry').click()
  await screen.getByRole('button', { name: 'salvar' }).click()
  const call = invoke.mock.calls.find((c) => c[0] === 'config:set')
  expect(call![1].patch.settings.telemetry).toBe(false)
})

test('telemetria vem marcada por padrão quando settings.telemetry é undefined', async () => {
  useSettings.setState({ settings: { ...DEFAULT_CONFIG.settings, telemetry: undefined } })
  const screen = await render(<SettingsPanel onClose={() => {}} />)
  await expect.element(screen.getByLabelText('telemetry')).toBeChecked()
})

// F9 (Config Geral) — LLM padrão do orquestrador + low-gpu + referência de atalhos.

test('salvar orchestratorModel envia no patch', async () => {
  const screen = await render(<SettingsPanel onClose={() => {}} />)
  await screen.getByLabelText('orchestratorModel').fill('claude-opus-4')
  await screen.getByRole('button', { name: 'salvar' }).click()
  const call = invoke.mock.calls.find((c) => c[0] === 'config:set')
  expect(call![1].patch.settings.orchestratorModel).toBe('claude-opus-4')
})

test('marcar lowGpu envia lowGpu: true no patch', async () => {
  const screen = await render(<SettingsPanel onClose={() => {}} />)
  await screen.getByLabelText('lowGpu').click()
  await screen.getByRole('button', { name: 'salvar' }).click()
  const call = invoke.mock.calls.find((c) => c[0] === 'config:set')
  expect(call![1].patch.settings.lowGpu).toBe(true)
})

test('lowGpu vem desmarcado por padrão quando settings.lowGpu é undefined', async () => {
  useSettings.setState({ settings: { ...DEFAULT_CONFIG.settings, lowGpu: undefined } })
  const screen = await render(<SettingsPanel onClose={() => {}} />)
  await expect.element(screen.getByLabelText('lowGpu')).not.toBeChecked()
})

test('referência de atalhos lista os bindings globais reais do App.tsx (onKey)', async () => {
  const screen = await render(<SettingsPanel onClose={() => {}} />)
  const list = screen.getByLabelText('shortcuts-reference')
  await expect.element(list).toHaveTextContent('Ctrl/Cmd+P')
  await expect.element(list).toHaveTextContent('Ctrl/Cmd+Shift+F')
  await expect.element(list).toHaveTextContent('Ctrl/Cmd+T')
})

// --- F8 (Harness automático) — seção Settings (H6) ---

test('harnessEnabled vem desmarcado por padrão e classificador em heurística', async () => {
  const screen = await render(<SettingsPanel onClose={() => {}} />)
  await expect.element(screen.getByLabelText('harnessEnabled')).not.toBeChecked()
  await expect.element(screen.getByLabelText('harnessClassifier')).toHaveValue('heuristica')
})

test('marcar harnessEnabled + trocar classificador envia autoHarness no patch', async () => {
  const screen = await render(<SettingsPanel onClose={() => {}} />)
  await screen.getByLabelText('harnessEnabled').click()
  await screen.getByLabelText('harnessClassifier').selectOptions('llm')
  await screen.getByRole('button', { name: 'salvar' }).click()
  const call = invoke.mock.calls.find((c) => c[0] === 'config:set')
  expect(call![1].patch.settings.autoHarness).toEqual({ enabled: true, classifier: 'llm' })
})

test('tabela mostra os 9 tipos com os defaults builtin', async () => {
  const screen = await render(<SettingsPanel onClose={() => {}} />)
  await expect.element(screen.getByTestId('harness-table')).toBeVisible()
  await expect.element(screen.getByLabelText('harness-tier-fix')).toHaveValue('medio')
  await expect.element(screen.getByLabelText('harness-tier-docs')).toHaveValue('barato')
  await expect.element(screen.getByLabelText('harness-skills-docs')).toHaveValue('readme-updater, changelog-writer, pr-description-helper')
})

test('editar tier de um tipo e salvar envia harnessOverride no patch', async () => {
  const screen = await render(<SettingsPanel onClose={() => {}} />)
  await screen.getByLabelText('harness-tier-docs').selectOptions('forte')
  await screen.getByRole('button', { name: 'salvar' }).click()
  const call = invoke.mock.calls.find((c) => c[0] === 'config:set')
  expect(call![1].patch.settings.harnessOverride).toEqual({ docs: { tier: 'forte' } })
})

test('editar skills (csv) de um tipo reflete na tabela', async () => {
  const screen = await render(<SettingsPanel onClose={() => {}} />)
  await screen.getByLabelText('harness-skills-fix').fill('minha-skill, outra-skill')
  await screen.getByRole('button', { name: 'salvar' }).click()
  const call = invoke.mock.calls.find((c) => c[0] === 'config:set')
  expect(call![1].patch.settings.harnessOverride).toEqual({ fix: { skills: ['minha-skill', 'outra-skill'] } })
})

test('editar gates (csv de labels) gera RecipeGate com id derivado', async () => {
  const screen = await render(<SettingsPanel onClose={() => {}} />)
  await screen.getByLabelText('harness-gates-ops').fill('Aprovar antes de subir')
  await screen.getByRole('button', { name: 'salvar' }).click()
  const call = invoke.mock.calls.find((c) => c[0] === 'config:set')
  expect(call![1].patch.settings.harnessOverride).toEqual({
    ops: { gates: [{ id: 'ops-aprovar-antes-de-subir', label: 'Aprovar antes de subir' }] },
  })
})

test('restaurar padrão por linha volta aquele tipo ao builtin, sem afetar os outros', async () => {
  const screen = await render(<SettingsPanel onClose={() => {}} />)
  await screen.getByLabelText('harness-tier-fix').selectOptions('forte')
  await screen.getByLabelText('harness-tier-docs').selectOptions('forte')
  await screen.getByTestId('harness-reset-fix').click()
  await expect.element(screen.getByLabelText('harness-tier-fix')).toHaveValue('medio')
  await expect.element(screen.getByLabelText('harness-tier-docs')).toHaveValue('forte')
})

test('restaurar tudo limpa o override inteiro', async () => {
  const screen = await render(<SettingsPanel onClose={() => {}} />)
  await screen.getByLabelText('harness-tier-fix').selectOptions('forte')
  await screen.getByLabelText('harness-tier-docs').selectOptions('forte')
  await screen.getByTestId('harness-reset-all').click()
  await expect.element(screen.getByLabelText('harness-tier-fix')).toHaveValue('medio')
  await expect.element(screen.getByLabelText('harness-tier-docs')).toHaveValue('barato')
})

test('tabela parte do harnessOverride já persistido em settings', async () => {
  useSettings.setState({
    settings: { ...DEFAULT_CONFIG.settings, harnessOverride: { review: { tier: 'medio' } } },
  })
  const screen = await render(<SettingsPanel onClose={() => {}} />)
  await expect.element(screen.getByLabelText('harness-tier-review')).toHaveValue('medio')
})
