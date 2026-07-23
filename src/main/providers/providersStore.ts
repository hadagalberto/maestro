import { randomUUID } from 'node:crypto'
import type { RemoteProviderConfig, RemoteProviderInput, RemoteProviderView } from '@shared/providers'
import type { ConfigStore } from '../configStore'
import type { KeyStore } from './keyStore'

// CRUD dos metadados de provider remoto (settings.remoteProviders, persistido no
// configStore) + delegação da key ao KeyStore (cifrado, separado — nunca no mesmo JSON).
export class ProvidersStore {
  constructor(private config: ConfigStore, private keys: KeyStore) {}

  private raw(): RemoteProviderConfig[] {
    return this.config.get().settings.remoteProviders ?? []
  }

  list(): RemoteProviderView[] {
    return this.raw().map((p) => ({ ...p, hasKey: this.keys.has(p.id) }))
  }

  // Uso interno (main-only, ex.: testRemote precisa do baseUrl cru pra montar a request) —
  // não confundir com list()/RemoteProviderView, que é o shape exposto ao renderer.
  get(id: string): RemoteProviderConfig | undefined {
    return this.raw().find((p) => p.id === id)
  }

  add(input: RemoteProviderInput): RemoteProviderView[] {
    const entry: RemoteProviderConfig = {
      id: randomUUID(),
      name: input.name.trim(),
      baseUrl: input.baseUrl.trim(),
      models: input.models.map((m) => m.trim()).filter(Boolean),
    }
    this.config.set({ settings: { remoteProviders: [...this.raw(), entry] } })
    return this.list()
  }

  remove(id: string): RemoteProviderView[] {
    this.config.set({ settings: { remoteProviders: this.raw().filter((p) => p.id !== id) } })
    this.keys.clear(id)
    return this.list()
  }

  setKey(id: string, key: string): RemoteProviderView[] {
    if (!this.raw().some((p) => p.id === id)) throw new Error('provider remoto não encontrado')
    this.keys.set(id, key)
    return this.list()
  }

  clearKey(id: string): RemoteProviderView[] {
    this.keys.clear(id)
    return this.list()
  }

  testPresence(id: string): { ok: boolean; message?: string } {
    const p = this.raw().find((x) => x.id === id)
    if (!p) return { ok: false, message: 'provider não encontrado' }
    if (!p.baseUrl) return { ok: false, message: 'baseUrl não configurada' }
    if (!this.keys.has(id)) return { ok: false, message: 'sem API key configurada' }
    return { ok: true, message: 'baseUrl e API key configuradas' }
  }
}
