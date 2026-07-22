import { describe, it, expect, vi, beforeEach } from 'vitest'

const { mockStore, data } = vi.hoisted(() => {
  const data: Record<string, unknown> = {}
  const mockStore = { get: (k: string) => data[k], set: vi.fn((k: string, v: unknown) => { data[k] = v }) }
  return { mockStore, data }
})
vi.mock('electron-store', () => ({ default: vi.fn(function () { return mockStore }) }))

import { ConfigStore } from '../configStore'
import { ProvidersStore } from './providersStore'
import type { KeyStore } from './keyStore'

beforeEach(() => { for (const k of Object.keys(data)) delete data[k]; mockStore.set.mockClear() })

// KeyStore fake em memória — providersStore.test não precisa da criptografia real
// (isso é responsabilidade de keyStore.test.ts); aqui testamos só a delegação/CRUD.
function fakeKeys(): KeyStore {
  const store = new Map<string, string>()
  return {
    has: (id: string) => store.has(id),
    set: (id: string, key: string) => { store.set(id, key) },
    clear: (id: string) => { store.delete(id) },
    reveal: (id: string) => store.get(id) ?? null,
  } as unknown as KeyStore
}

describe('ProvidersStore', () => {
  it('list() vazio quando não há providers remotos', () => {
    const s = new ProvidersStore(new ConfigStore(), fakeKeys())
    expect(s.list()).toEqual([])
  })

  it('add() persiste metadados (id/name/baseUrl/models) sem key, hasKey:false', () => {
    const s = new ProvidersStore(new ConfigStore(), fakeKeys())
    const list = s.add({ name: 'OpenRouter', baseUrl: 'https://openrouter.ai/api/v1', models: ['gpt-5.1', 'claude-3'] })
    expect(list).toHaveLength(1)
    expect(list[0]).toMatchObject({ name: 'OpenRouter', baseUrl: 'https://openrouter.ai/api/v1', models: ['gpt-5.1', 'claude-3'], hasKey: false })
    expect(list[0].id).toBeTruthy()
  })

  it('setKey()/clearKey() alteram hasKey sem tocar nos metadados', () => {
    const s = new ProvidersStore(new ConfigStore(), fakeKeys())
    const [p] = s.add({ name: 'Fireworks', baseUrl: 'https://api.fireworks.ai', models: ['m1'] })
    const afterSet = s.setKey(p.id, 'sk-abc')
    expect(afterSet.find((x) => x.id === p.id)?.hasKey).toBe(true)
    const afterClear = s.clearKey(p.id)
    expect(afterClear.find((x) => x.id === p.id)?.hasKey).toBe(false)
  })

  it('setKey() em provider inexistente lança', () => {
    const s = new ProvidersStore(new ConfigStore(), fakeKeys())
    expect(() => s.setKey('nope', 'sk-1')).toThrow(/não encontrado/)
  })

  it('remove() tira dos metadados E limpa a key', () => {
    const keys = fakeKeys()
    const s = new ProvidersStore(new ConfigStore(), keys)
    const [p] = s.add({ name: 'MIMO', baseUrl: 'https://mimo.example', models: ['m1'] })
    s.setKey(p.id, 'sk-1')
    expect(keys.has(p.id)).toBe(true)
    const list = s.remove(p.id)
    expect(list).toEqual([])
    expect(keys.has(p.id)).toBe(false)
  })

  it('testPresence(): sem provider → ok:false; sem key → ok:false; com baseUrl+key → ok:true', () => {
    const s = new ProvidersStore(new ConfigStore(), fakeKeys())
    expect(s.testPresence('nope').ok).toBe(false)
    const [p] = s.add({ name: 'DeepSeek', baseUrl: 'https://api.deepseek.com', models: ['m1'] })
    expect(s.testPresence(p.id).ok).toBe(false)
    s.setKey(p.id, 'sk-1')
    expect(s.testPresence(p.id).ok).toBe(true)
  })

  it('vários providers coexistem independentemente', () => {
    const s = new ProvidersStore(new ConfigStore(), fakeKeys())
    s.add({ name: 'A', baseUrl: 'https://a', models: ['m1'] })
    s.add({ name: 'B', baseUrl: 'https://b', models: ['m2'] })
    expect(s.list()).toHaveLength(2)
  })
})
