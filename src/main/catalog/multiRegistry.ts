// F8 (App schema+multi) — funde N RegistryClient (um por fonte HABILITADA) num único
// CatalogIndex. Precedência por ORDEM da lista de fontes: em colisão de id, a fonte mais à
// frente vence — dedup via Map "grava só se ausente" preservando a ordem de iteração. Só a
// fonte reservada DEFAULT_SOURCE_ID recebe o merge com o índice bundled do app (loadBundled/
// readBundledFile, ver registryClient.ts) — fontes adicionadas pelo usuário são puramente
// remotas (registriesConfig.ts nunca gera esse id pra elas).
//
// Uma fonte que falhar (offline, índice inválido, sem cache/bundled pra cair) não derruba as
// demais: RegistryClient.index() já teria lançado só para ELA — capturamos e seguimos com o
// resto, subindo `stale` (design doc §10 risco 6: "o agregador segue com as demais e mantém
// os itens antigos daquela fonte"; aqui o equivalente é "as OUTRAS fontes seguem servindo").
// catalog:search nunca deveria ficar vazio só porque uma fonte de terceiro caiu.

import type { CatalogIndex, CatalogItem } from '@shared/skills'
import type { RegistrySourceConfig } from '@shared/registries'
import { RegistryClient, type RegistryDeps } from './registryClient'
import { DEFAULT_SOURCE_ID } from './registriesConfig'
import { catalogItemSchema } from '@shared/schemas'
import { isDeepStrictEqual } from 'node:util'

export type MultiRegistryDeps = Pick<RegistryDeps, 'fetchText' | 'fetchBin' | 'now' | 'cache'> &
  Partial<Pick<RegistryDeps, 'loadBundled' | 'readBundledFile'>>

const EMPTY_INDEX: CatalogIndex = { version: 1, updatedAt: new Date(0).toISOString(), items: [] }

export class MultiRegistry {
  constructor(private sources: () => RegistrySourceConfig[], private deps: MultiRegistryDeps) {}

  private clients(): { source: RegistrySourceConfig; client: RegistryClient }[] {
    return this.sources()
      .filter((s) => s.enabled)
      .map((s) => ({
        source: s,
        client: new RegistryClient(() => s.url, {
          fetchText: this.deps.fetchText,
          fetchBin: this.deps.fetchBin,
          now: this.deps.now,
          cache: this.deps.cache,
          ...(s.id === DEFAULT_SOURCE_ID
            ? { loadBundled: this.deps.loadBundled, readBundledFile: this.deps.readBundledFile }
            : {}),
        }),
      }))
  }

  async index(force = false): Promise<{ index: CatalogIndex; stale: boolean }> {
    const entries = this.clients()
    if (entries.length === 0) return { index: EMPTY_INDEX, stale: false }
    const results = await Promise.all(
      entries.map(async ({ client }) => {
        try {
          return await client.index(force)
        } catch {
          return null // fonte indisponível (offline + sem cache/bundled) — segue com as demais
        }
      }),
    )
    const byId = new Map<string, CatalogItem>()
    let stale = false
    let updatedAt = ''
    for (const r of results) {
      if (!r) { stale = true; continue }
      if (r.stale) stale = true
      if (r.index.updatedAt > updatedAt) updatedAt = r.index.updatedAt
      for (const it of r.index.items) {
        if (!byId.has(it.id)) byId.set(it.id, it) // primeira fonte da lista a declarar o id vence
      }
    }
    return { index: { version: 1, updatedAt: updatedAt || EMPTY_INDEX.updatedAt, items: [...byId.values()] }, stale }
  }

  /** Roteia pra RegistryClient da fonte cujo índice (já cacheado — TTL próprio por fonte)
   *  contém o item, na ordem de precedência das fontes. */
  async fetchItemFiles(item: CatalogItem): Promise<{ rel: string; content: Buffer }[]> {
    const entries = this.clients()
    if (entries.length === 0) throw new Error('nenhuma fonte de catálogo habilitada')
    for (const { client } of entries) {
      const result = await client.index().catch(() => null)
      const match = result?.index.items.find((it) => it.id === item.id)
      if (!match) continue
      if (!isDeepStrictEqual(match, catalogItemSchema.parse(item))) throw new Error('item alterado no catálogo')
      return client.fetchItemFiles(match)
    }
    throw new Error('item não encontrado em uma fonte habilitada')
  }
}
