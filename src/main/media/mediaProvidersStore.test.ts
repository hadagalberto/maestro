import { describe, it, expect, vi, beforeEach } from 'vitest'

const { mockStore, data } = vi.hoisted(() => {
  const data: Record<string, unknown> = {}
  const mockStore = { get: (k: string) => data[k], set: vi.fn((k: string, v: unknown) => { data[k] = v }) }
  return { mockStore, data }
})
vi.mock('electron-store', () => ({ default: vi.fn(function () { return mockStore }) }))

import { ConfigStore } from '../configStore'
import { MediaProvidersStore } from './mediaProvidersStore'
import type { KeyStore } from '../providers/keyStore'

beforeEach(() => { for (const k of Object.keys(data)) delete data[k]; mockStore.set.mockClear() })

// KeyStore fake em memória — mesmo molde de providersStore.test.ts (a criptografia real é
// responsabilidade de keyStore.test.ts).
function fakeKeys(): KeyStore {
  const store = new Map<string, string>()
  return {
    has: (id: string) => store.has(id),
    set: (id: string, key: string) => { store.set(id, key) },
    clear: (id: string) => { store.delete(id) },
    reveal: (id: string) => store.get(id) ?? null,
  } as unknown as KeyStore
}

describe('MediaProvidersStore', () => {
  it('list() começa com os 4 providers, todos disabled/sem key', () => {
    const s = new MediaProvidersStore(new ConfigStore(), fakeKeys())
    const list = s.list()
    expect(list).toHaveLength(4)
    expect(list.map((p) => p.id)).toEqual(['imageGoogle', 'imageOpenai', 'videoReplicate', 'audioElevenlabs'])
    expect(list.every((p) => p.enabled === false && p.hasKey === false)).toBe(true)
  })

  it('setEnabled() liga o flag de um provider sem afetar os outros', () => {
    const s = new MediaProvidersStore(new ConfigStore(), fakeKeys())
    const list = s.setEnabled('imageGoogle', true)
    expect(list.find((p) => p.id === 'imageGoogle')?.enabled).toBe(true)
    expect(list.find((p) => p.id === 'imageOpenai')?.enabled).toBe(false)
  })

  it('setKey()/clearKey() alteram hasKey (a key nunca aparece em list())', () => {
    const s = new MediaProvidersStore(new ConfigStore(), fakeKeys())
    const afterSet = s.setKey('audioElevenlabs', 'sk-abc')
    expect(afterSet.find((p) => p.id === 'audioElevenlabs')?.hasKey).toBe(true)
    expect(JSON.stringify(afterSet)).not.toContain('sk-abc')
    const afterClear = s.clearKey('audioElevenlabs')
    expect(afterClear.find((p) => p.id === 'audioElevenlabs')?.hasKey).toBe(false)
  })

  it('isReady() exige enabled=true E hasKey — nem um nem outro isolado bastam', () => {
    const s = new MediaProvidersStore(new ConfigStore(), fakeKeys())
    expect(s.isReady('imageGoogle')).toBe(false)
    s.setEnabled('imageGoogle', true)
    expect(s.isReady('imageGoogle')).toBe(false) // habilitado mas sem key
    s.setKey('imageGoogle', 'sk-1')
    expect(s.isReady('imageGoogle')).toBe(true)
  })

  it('reveal() só devolve a key quando o provider está com key configurada', () => {
    const s = new MediaProvidersStore(new ConfigStore(), fakeKeys())
    expect(s.reveal('imageGoogle')).toBeNull()
    s.setKey('imageGoogle', 'sk-1')
    expect(s.reveal('imageGoogle')).toBe('sk-1')
  })

  it('defaultFor() devolve o primeiro provider pronto (enabled+key) da modalidade; null se nenhum', () => {
    const s = new MediaProvidersStore(new ConfigStore(), fakeKeys())
    expect(s.defaultFor('image')).toBeNull()
    s.setEnabled('imageOpenai', true)
    s.setKey('imageOpenai', 'sk-1')
    expect(s.defaultFor('image')).toBe('imageOpenai')
    expect(s.defaultFor('video')).toBeNull()
  })

  it('namespace de key não colide com providers remotos (KeyStore compartilhado)', () => {
    const keys = fakeKeys()
    const s = new MediaProvidersStore(new ConfigStore(), keys)
    s.setKey('imageGoogle', 'sk-media')
    keys.set('imageGoogle', 'sk-remote-provider-com-mesmo-id') // id de provider remoto colidindo por acidente
    expect(s.reveal('imageGoogle')).toBe('sk-media') // namespace "media:" preserva o isolamento
  })
})
