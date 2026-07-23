// F5 §4.10 — persistência do catálogo: cache do índice (TTL controlado pelo RegistryClient,
// aqui só guardamos fetchedAt) + MRU de installs. Mesmo padrão do PinsStore
// (electron-store nomeado + cap simples).
//
// F8 (App schema+multi) — o cache é um MAPA por baseUrl (não mais um slot único): o
// MultiRegistry instancia um RegistryClient por fonte habilitada e todos compartilham este
// CatalogStore; um slot único faria a fonte B invalidar o cache da fonte A a cada busca.
// Cache é efêmero (TTL 15min no RegistryClient) — a migração do slot antigo simplesmente
// perde o cache existente na 1ª execução pós-upgrade (refetch normal, sem risco de dado).

import ElectronStore from 'electron-store'
import type { CatalogIndex, SkillCli } from '@shared/skills'

const Store = (ElectronStore as unknown as { default?: typeof ElectronStore }).default ?? ElectronStore
const INSTALLS_CAP = 100

interface CacheEntry { index: CatalogIndex; fetchedAt: number }
interface InstallEntry { id: string; cli: SkillCli; at: number }

export class CatalogStore {
  private store = new Store<{ cacheByUrl: Record<string, CacheEntry>; installs: InstallEntry[] }>({ name: 'maestro-catalog' })

  getCache(baseUrl: string): { index: CatalogIndex; fetchedAt: number } | null {
    const map = this.store.get('cacheByUrl') ?? {}
    return map[baseUrl] ?? null
  }

  setCache(baseUrl: string, index: CatalogIndex, fetchedAt: number): void {
    const map = this.store.get('cacheByUrl') ?? {}
    this.store.set('cacheByUrl', { ...map, [baseUrl]: { index, fetchedAt } })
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
