import { describe, it, expect, vi, beforeEach } from 'vitest'
import { useSettings } from './settingsStore'
import { DEFAULT_CONFIG } from '@shared/types'

const invoke = vi.fn()

beforeEach(() => {
  invoke.mockReset().mockResolvedValue(undefined)
  // @ts-expect-error test stub for window.term
  globalThis.window = { term: { invoke } }
  useSettings.setState({ settings: { ...DEFAULT_CONFIG.settings } })
})

describe('settingsStore', () => {
  it('hydrate substitui o settings por completo', () => {
    useSettings.getState().hydrate({ ...DEFAULT_CONFIG.settings, fontSize: 20, lowGpu: true })
    expect(useSettings.getState().settings.fontSize).toBe(20)
    expect(useSettings.getState().settings.lowGpu).toBe(true)
  })

  // F9 (Config Geral): patch parcial de orchestratorModel/orchestratorProvider/lowGpu —
  // não deve apagar as demais chaves já hidratadas (merge, não replace).
  it('patch envia config:set com o patch parcial e faz merge no store local', async () => {
    await useSettings.getState().patch({ orchestratorModel: 'claude-opus-4', orchestratorProvider: 'anthropic' })

    expect(invoke).toHaveBeenCalledWith('config:set', {
      patch: { settings: { orchestratorModel: 'claude-opus-4', orchestratorProvider: 'anthropic' } },
    })
    const s = useSettings.getState().settings
    expect(s.orchestratorModel).toBe('claude-opus-4')
    expect(s.orchestratorProvider).toBe('anthropic')
    // demais chaves hidratadas antes do patch continuam intactas
    expect(s.fontFamily).toBe(DEFAULT_CONFIG.settings.fontFamily)
  })

  it('patch de lowGpu:true não afeta outras chaves', async () => {
    await useSettings.getState().patch({ lowGpu: true })

    expect(useSettings.getState().settings.lowGpu).toBe(true)
    expect(useSettings.getState().settings.scrollback).toBe(DEFAULT_CONFIG.settings.scrollback)
  })
})
