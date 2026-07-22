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

test('salvar orchestratorModel/orchestratorProvider envia ambos no patch', async () => {
  const screen = await render(<SettingsPanel onClose={() => {}} />)
  await screen.getByLabelText('orchestratorModel').fill('claude-opus-4')
  await screen.getByLabelText('orchestratorProvider').fill('anthropic')
  await screen.getByRole('button', { name: 'salvar' }).click()
  const call = invoke.mock.calls.find((c) => c[0] === 'config:set')
  expect(call![1].patch.settings.orchestratorModel).toBe('claude-opus-4')
  expect(call![1].patch.settings.orchestratorProvider).toBe('anthropic')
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
