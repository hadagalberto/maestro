import { render } from 'vitest-browser-react'
import { expect, test, vi, beforeEach } from 'vitest'
import { MediaPanel } from './MediaPanel'
import type { MediaProviderView } from '@shared/ipc'

let providers: MediaProviderView[]
let invoke: ReturnType<typeof vi.fn>

function baseProviders(): MediaProviderView[] {
  return [
    { id: 'imageGoogle', modality: 'image', label: 'Google (Gemini)', tool: 'image_generate', enabled: false, hasKey: false },
    { id: 'imageOpenai', modality: 'image', label: 'OpenAI (Images)', tool: 'image_generate', enabled: false, hasKey: false },
    { id: 'videoReplicate', modality: 'video', label: 'Replicate', tool: 'video_generate', enabled: false, hasKey: false },
    { id: 'audioElevenlabs', modality: 'audio', label: 'ElevenLabs', tool: 'audio_generate', enabled: false, hasKey: false },
  ]
}

beforeEach(() => {
  providers = baseProviders()
  invoke = vi.fn(async (ch: string, args?: unknown) => {
    if (ch === 'media:listProviders') return providers
    if (ch === 'media:setEnabled') {
      const a = args as { id: string; enabled: boolean }
      providers = providers.map((p) => (p.id === a.id ? { ...p, enabled: a.enabled } : p))
      return providers
    }
    if (ch === 'media:setKey') {
      const a = args as { id: string; key: string }
      providers = providers.map((p) => (p.id === a.id ? { ...p, hasKey: true } : p))
      return providers
    }
    if (ch === 'media:clearKey') {
      const a = args as { id: string }
      providers = providers.map((p) => (p.id === a.id ? { ...p, hasKey: false } : p))
      return providers
    }
    return undefined
  })
  ;(window as unknown as { term: unknown }).term = { invoke }
})

test('lista os 4 providers com estado SEM KEY e a tool MCP correspondente', async () => {
  const screen = await render(<MediaPanel onClose={() => {}} />)
  await vi.waitFor(() => expect(invoke).toHaveBeenCalledWith('media:listProviders', undefined))
  await expect.element(screen.getByTestId('media-status-imageGoogle')).toHaveTextContent('SEM KEY')
  await expect.element(screen.getByTestId('media-provider-imageGoogle')).toHaveTextContent('image_generate')
  await expect.element(screen.getByTestId('media-provider-videoReplicate')).toHaveTextContent('video_generate')
  await expect.element(screen.getByTestId('media-provider-audioElevenlabs')).toHaveTextContent('audio_generate')
})

test('marcar habilitado chama media:setEnabled', async () => {
  const screen = await render(<MediaPanel onClose={() => {}} />)
  await vi.waitFor(() => expect(invoke).toHaveBeenCalledWith('media:listProviders', undefined))
  await screen.getByLabelText('habilitar-imageGoogle').click()
  await vi.waitFor(() => expect(invoke).toHaveBeenCalledWith('media:setEnabled', { id: 'imageGoogle', enabled: true }))
})

test('salvar key chama media:setKey, mostra CONFIGURADO e nunca deixa a key em texto plano no DOM', async () => {
  const screen = await render(<MediaPanel onClose={() => {}} />)
  await vi.waitFor(() => expect(invoke).toHaveBeenCalledWith('media:listProviders', undefined))
  await screen.getByLabelText('key-audioElevenlabs').fill('sk-super-secret')
  await screen.getByTestId('media-provider-audioElevenlabs').getByText('salvar key').click()
  await vi.waitFor(() => expect(invoke).toHaveBeenCalledWith('media:setKey', { id: 'audioElevenlabs', key: 'sk-super-secret' }))
  await expect.element(screen.getByTestId('media-status-audioElevenlabs')).toHaveTextContent('CONFIGURADO')
  await expect.element(screen.getByTestId('media-panel')).not.toContainHTML('sk-super-secret')
})

test('limpar key chama media:clearKey e volta a SEM KEY', async () => {
  providers = baseProviders().map((p) => (p.id === 'videoReplicate' ? { ...p, hasKey: true } : p))
  const screen = await render(<MediaPanel onClose={() => {}} />)
  await vi.waitFor(() => expect(invoke).toHaveBeenCalledWith('media:listProviders', undefined))
  await expect.element(screen.getByTestId('media-status-videoReplicate')).toHaveTextContent('CONFIGURADO')
  await screen.getByTestId('media-provider-videoReplicate').getByText('limpar key').click()
  await vi.waitFor(() => expect(invoke).toHaveBeenCalledWith('media:clearKey', { id: 'videoReplicate' }))
  await expect.element(screen.getByTestId('media-status-videoReplicate')).toHaveTextContent('SEM KEY')
})
