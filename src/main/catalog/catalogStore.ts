// F5 §4.10 — persistência do catálogo: cache do índice (TTL controlado pelo RegistryClient,
// aqui só guardamos fetchedAt) + MRU de installs. Mesmo padrão do PinsStore
// (electron-store nomeado + cap simples).

import ElectronStore from 'electron-store'
import type { CatalogIndex, SkillCli } from '@shared/skills'

const Store = (ElectronStore as unknown as { default?: typeof ElectronStore }).default ?? ElectronStore
const INSTALLS_CAP = 100

interface CacheEntry { index: CatalogIndex; fetchedAt: number; baseUrl: string }
interface InstallEntry { id: string; cli: SkillCli; at: number }

export class CatalogStore {
  private store = new Store<{ cache: CacheEntry | null; installs: InstallEntry[] }>({ name: 'maestro-catalog' })

  // baseUrl diferente do cache atual (troca de registryUrl) → cache não vale, devolve null.
  getCache(baseUrl: string): { index: CatalogIndex; fetchedAt: number } | null {
    const c = this.store.get('cache')
    if (!c || c.baseUrl !== baseUrl) return null
    return { index: c.index, fetchedAt: c.fetchedAt }
  }

  setCache(baseUrl: string, index: CatalogIndex, fetchedAt: number): void {
    this.store.set('cache', { index, fetchedAt, baseUrl })
  }

  pushInstall(id: string, cli: SkillCli): void {
    const list = this.store.get('installs') ?? []
    const next = [...list, { id, cli, at: Date.now() }].slice(-INSTALLS_CAP)
    this.store.set('installs', next)
  }

  listInstalls(): InstallEntry[] {
    return this.store.get('installs') ?? []
  }
}
