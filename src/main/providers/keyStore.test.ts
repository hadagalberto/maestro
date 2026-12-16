import { describe, it, expect, vi, beforeEach } from 'vitest'

const { mockStore, data } = vi.hoisted(() => {
  const data: Record<string, unknown> = {}
  const mockStore = { get: (k: string) => data[k], set: vi.fn((k: string, v: unknown) => { data[k] = v }) }
  return { mockStore, data }
})
vi.mock('electron-store', () => ({ default: vi.fn(function () { return mockStore }) }))
// KeyStore importa `safeStorage` de 'electron' só como DEFAULT do construtor — os testes
// injetam um SafeStorageLike próprio, então o mock do módulo só precisa não quebrar o import.
vi.mock('electron', () => ({ safeStorage: {} }))

import { KeyStore } from './keyStore'

beforeEach(() => { for (const k of Object.keys(data)) delete data[k]; mockStore.set.mockClear() })

function fakeSafe(available = true) {
  const enc = new Map<string, string>()
  return {
    isEncryptionAvailable: () => available,
    encryptString: (plain: string) => { const b = Buffer.from(`enc:${plain}`); return b },
    decryptString: (buf: Buffer) => buf.toString().replace(/^enc:/, ''),
  }
}

describe('KeyStore', () => {
  it('has() false quando nunca setou', () => {
    const ks = new KeyStore(fakeSafe())
    expect(ks.has('p1')).toBe(false)
  })

  it('set() cifra via safeStorage e persiste só o buffer base64 (nunca a key em texto plano)', () => {
    const safe = fakeSafe()
    const ks = new KeyStore(safe)
    ks.set('p1', 'sk-super-secret')
    expect(ks.has('p1')).toBe(true)
    const persisted = JSON.stringify(data['keys'])
    expect(persisted).not.toContain('sk-super-secret')
  })

  it('reveal() decifra de volta a key original (uso interno, nunca via IPC)', () => {
    const ks = new KeyStore(fakeSafe())
    ks.set('p1', 'sk-super-secret')
    expect(ks.reveal('p1')).toBe('sk-super-secret')
  })

  it('reveal() null quando não há key', () => {
    const ks = new KeyStore(fakeSafe())
    expect(ks.reveal('nope')).toBeNull()
  })

  it('clear() remove a key; idempotente se já não existe', () => {
    const ks = new KeyStore(fakeSafe())
    ks.set('p1', 'sk-1')
    ks.clear('p1')
    expect(ks.has('p1')).toBe(false)
    expect(() => ks.clear('p1')).not.toThrow()
  })

  it('set() lança e não persiste quando o cofre do SO está indisponível', () => {
    const ks = new KeyStore(fakeSafe(false))
    expect(() => ks.set('p1', 'sk-1')).toThrow(/cofre/i)
    expect(ks.has('p1')).toBe(false)
  })

  it('rejects Linux basic_text while preserving an existing stored key', () => {
    // Electron documents basic_text as encryption with a hard-coded password.
    // https://www.electronjs.org/docs/latest/api/safe-storage
    const safe = fakeSafe()
    const realVault = new KeyStore({ ...safe, getSelectedStorageBackend: () => 'gnome_libsecret' }, 'linux')
    realVault.set('provider', 'original-fixture')
    const encrypted = data.keys
    const unsafeVault = new KeyStore({ ...safe, getSelectedStorageBackend: () => 'basic_text' }, 'linux')
    expect(() => unsafeVault.set('provider', 'new-fixture')).toThrow(/cofre/i)
    expect(data.keys).toBe(encrypted)
    expect(realVault.reveal('provider')).toBe('original-fixture')
  })

  it('múltiplos providers não colidem', () => {
    const ks = new KeyStore(fakeSafe())
    ks.set('p1', 'sk-1')
    ks.set('p2', 'sk-2')
    expect(ks.reveal('p1')).toBe('sk-1')
    expect(ks.reveal('p2')).toBe('sk-2')
    ks.clear('p1')
    expect(ks.has('p1')).toBe(false)
    expect(ks.has('p2')).toBe(true)
  })
})
