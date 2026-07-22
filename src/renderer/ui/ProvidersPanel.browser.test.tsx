import { render } from 'vitest-browser-react'
import { expect, test, vi, beforeEach } from 'vitest'
import { ProvidersPanel } from './ProvidersPanel'
import type { CliDetection, RemoteProviderView } from '@shared/ipc'

const CLIS: CliDetection[] = [
  { cli: 'claude', present: true, models: ['sonnet', 'opus', 'haiku', 'fable'] },
  { cli: 'codex', present: false },
  { cli: 'gemini', present: false },
  { cli: 'antigravity', present: false },
  { cli: 'opencode', present: false },
  { cli: 'amp', present: false },
]

let remotes: RemoteProviderView[]
let invoke: ReturnType<typeof vi.fn>

beforeEach(() => {
  remotes = []
  invoke = vi.fn(async (ch: string, args?: unknown) => {
    if (ch === 'providers:detectClis') return CLIS
    if (ch === 'providers:listRemote') return remotes
    if (ch === 'providers:addRemote') {
      const a = args as { name: string; baseUrl: string; models: string[] }
      remotes = [...remotes, { id: 'p-new', name: a.name, baseUrl: a.baseUrl, models: a.models, hasKey: false }]
      return remotes
    }
    if (ch === 'providers:setKey') {
      const a = args as { id: string; key: string }
      remotes = remotes.map((r) => (r.id === a.id ? { ...r, hasKey: true } : r))
      return remotes
    }
    if (ch === 'providers:clearKey') {
      const a = args as { id: string }
      remotes = remotes.map((r) => (r.id === a.id ? { ...r, hasKey: false } : r))
      return remotes
    }
    if (ch === 'providers:removeRemote') {
      const a = args as { id: string }
      remotes = remotes.filter((r) => r.id !== a.id)
      return remotes
    }
    if (ch === 'providers:testRemote') {
      const a = args as { id: string }
      const p = remotes.find((r) => r.id === a.id)
      return p?.hasKey ? { ok: true, message: 'baseUrl e API key configuradas' } : { ok: false, message: 'sem API key configurada' }
    }
    return undefined
  })
  ;(window as unknown as { term: unknown }).term = { invoke }
})

test('lista a grade de CLIs detectados (ativo/ausente + contagem de modelos)', async () => {
  const screen = await render(<ProvidersPanel onClose={() => {}} />)
  await vi.waitFor(() => expect(invoke).toHaveBeenCalledWith('providers:detectClis', undefined))
  await expect.element(screen.getByTestId('cli-status-claude')).toHaveTextContent('ativo')
  await expect.element(screen.getByTestId('cli-card-claude')).toHaveTextContent('4 modelo(s)')
  await expect.element(screen.getByTestId('cli-status-codex')).toHaveTextContent('ausente')
})

test('sem providers remotos mostra estado vazio', async () => {
  const screen = await render(<ProvidersPanel onClose={() => {}} />)
  await vi.waitFor(() => expect(invoke).toHaveBeenCalledWith('providers:listRemote', undefined))
  await expect.element(screen.getByText('nenhum provider remoto')).toBeVisible()
})

test('adicionar provider remoto persiste metadados e mostra hasKey:false', async () => {
  const screen = await render(<ProvidersPanel onClose={() => {}} />)
  await vi.waitFor(() => expect(invoke).toHaveBeenCalledWith('providers:listRemote', undefined))
  await screen.getByText('+ adicionar').click()
  await screen.getByLabelText('remote-name').fill('OpenRouter')
  await screen.getByLabelText('remote-baseUrl').fill('https://openrouter.ai/api/v1')
  await screen.getByLabelText('remote-models').fill('gpt-5.1, claude-3')
  await screen.getByText('salvar').click()
  await vi.waitFor(() => expect(invoke).toHaveBeenCalledWith('providers:addRemote', {
    name: 'OpenRouter', baseUrl: 'https://openrouter.ai/api/v1', models: ['gpt-5.1', 'claude-3'],
  }))
  await expect.element(screen.getByTestId('remote-p-new')).toHaveTextContent('OpenRouter')
  await expect.element(screen.getByTestId('remote-haskey-p-new')).toHaveTextContent('sem key')
})

test('salvar key chama providers:setKey e nunca aparece no DOM como texto plano', async () => {
  remotes = [{ id: 'p1', name: 'Fireworks', baseUrl: 'https://api.fireworks.ai', models: ['m1'], hasKey: false }]
  const screen = await render(<ProvidersPanel onClose={() => {}} />)
  await vi.waitFor(() => expect(invoke).toHaveBeenCalledWith('providers:listRemote', undefined))
  await screen.getByLabelText('key-p1').fill('sk-super-secret')
  await screen.getByText('salvar key').click()
  await vi.waitFor(() => expect(invoke).toHaveBeenCalledWith('providers:setKey', { id: 'p1', key: 'sk-super-secret' }))
  await expect.element(screen.getByTestId('remote-haskey-p1')).toHaveTextContent('key configurada')
  await expect.element(screen.getByTestId('providers-panel')).not.toContainHTML('sk-super-secret')
})

test('testar reporta presença via providers:testRemote', async () => {
  remotes = [{ id: 'p1', name: 'Fireworks', baseUrl: 'https://api.fireworks.ai', models: ['m1'], hasKey: true }]
  const screen = await render(<ProvidersPanel onClose={() => {}} />)
  await vi.waitFor(() => expect(invoke).toHaveBeenCalledWith('providers:listRemote', undefined))
  await screen.getByText('testar').click()
  await vi.waitFor(() => expect(invoke).toHaveBeenCalledWith('providers:testRemote', { id: 'p1' }))
  await expect.element(screen.getByTestId('remote-test-p1')).toHaveTextContent('baseUrl e API key configuradas')
})

test('remover chama providers:removeRemote e tira o card da lista', async () => {
  remotes = [{ id: 'p1', name: 'Fireworks', baseUrl: 'https://api.fireworks.ai', models: ['m1'], hasKey: false }]
  const screen = await render(<ProvidersPanel onClose={() => {}} />)
  await vi.waitFor(() => expect(invoke).toHaveBeenCalledWith('providers:listRemote', undefined))
  await screen.getByText('remover').click()
  await vi.waitFor(() => expect(invoke).toHaveBeenCalledWith('providers:removeRemote', { id: 'p1' }))
  await expect.element(screen.getByText('nenhum provider remoto')).toBeVisible()
})
