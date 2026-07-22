// F5 §4.9 — cliente do marketplace OSS (repo git `maestro-registry`): índice JSON com
// cache TTL 15min + fallback stale quando offline, busca por substring, download de
// arquivos com caps de tamanho e verificação sha256 opcional.

import { createHash } from 'node:crypto'
import { catalogIndexSchema } from '@shared/schemas'
import type { CatalogIndex, CatalogItem, SkillCli } from '@shared/skills'
import type { CatalogStore } from './catalogStore'
import { safeRel } from '../skills/installer'

const TTL_MS = 15 * 60 * 1000
const MAX_FILE_BYTES = 512 * 1024
const MAX_TOTAL_BYTES = 2 * 1024 * 1024

export interface RegistryDeps {
  fetchText: (url: string) => Promise<string>   // net.fetch com timeout 10s (AbortController) — implementado no main
  fetchBin: (url: string) => Promise<Buffer>
  now: () => number
  cache: CatalogStore
}

// decisão provisória (§4.9 do design): repo a criar; registryUrl configurável permite
// mirror/dev local.
export const DEFAULT_REGISTRY_URL = 'https://raw.githubusercontent.com/hadagalberto/maestro-registry/main'

export class RegistryClient {
  constructor(private baseUrl: () => string, private deps: RegistryDeps) {}

  async index(force = false): Promise<{ index: CatalogIndex; stale: boolean }> {
    const base = this.baseUrl()
    const cached = this.deps.cache.getCache(base)
    if (!force && cached && this.deps.now() - cached.fetchedAt < TTL_MS) {
      return { index: cached.index, stale: false }
    }
    try {
      const text = await this.deps.fetchText(`${base}/index.json`)
      const data: unknown = JSON.parse(text)
      const parsed = catalogIndexSchema.safeParse(data)
      if (!parsed.success) throw new Error('índice do registry inválido — verifique registryUrl')
      this.deps.cache.setCache(base, parsed.data, this.deps.now())
      return { index: parsed.data, stale: false }
    } catch (e) {
      // offline/timeout ou índice inválido: mantém o cache anterior (stale); sem cache → propaga.
      if (cached) return { index: cached.index, stale: true }
      throw e instanceof Error ? e : new Error(String(e))
    }
  }

  async search(query: string, cli?: SkillCli): Promise<CatalogItem[]> {
    const { index } = await this.index()
    const q = query.trim().toLowerCase()
    return index.items.filter((it) => {
      if (cli && !it.clis.includes(cli)) return false
      if (!q) return true
      return (
        it.id.toLowerCase().includes(q) ||
        it.name.toLowerCase().includes(q) ||
        it.description.toLowerCase().includes(q) ||
        it.tags.some((t) => t.toLowerCase().includes(q))
      )
    })
  }

  async fetchItemFiles(item: CatalogItem): Promise<{ rel: string; content: Buffer }[]> {
    const base = this.baseUrl()
    let total = 0
    const out: { rel: string; content: Buffer }[] = []
    for (const rel of item.files) {
      if (safeRel(rel) == null) throw new Error(`arquivo com caminho inválido: ${rel}`)
      const content = await this.deps.fetchBin(`${base}/${item.dir}/${rel}`)
      if (content.length > MAX_FILE_BYTES) throw new Error(`arquivo "${rel}" excede o limite de 512KB`)
      total += content.length
      if (total > MAX_TOTAL_BYTES) throw new Error(`skill "${item.id}" excede o limite de 2MB`)
      const expected = item.sha256?.[rel]
      if (expected) {
        const actual = createHash('sha256').update(content).digest('hex')
        if (actual !== expected) throw new Error(`sha256 não confere para "${rel}"`)
      }
      out.push({ rel, content })
    }
    return out
  }
}
