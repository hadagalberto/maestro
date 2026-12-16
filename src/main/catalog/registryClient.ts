// F5 §4.9 — cliente do marketplace OSS (repo git `maestro-registry`): índice JSON com
// cache TTL 15min + fallback stale quando offline, busca por substring, download de
// arquivos com caps de tamanho e verificação sha256 opcional.

import { createHash } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { catalogIndexSchema } from '@shared/schemas'
import type { CatalogIndex, CatalogItem, SkillCli } from '@shared/skills'
import type { CatalogStore } from './catalogStore'
import { safeRel } from '../skills/installer'
import { MAX_FILE_BYTES } from './registryFetch'

const TTL_MS = 15 * 60 * 1000
const MAX_TOTAL_BYTES = 2 * 1024 * 1024

export interface RegistryDeps {
  fetchText: (url: string, localBase?: string) => Promise<string>
  fetchBin: (url: string, localBase?: string) => Promise<Buffer>
  now: () => number
  cache: CatalogStore
  // core (marketplace unificado) — index bundled no app (resources/registry/index.json),
  // usado como fallback quando o remoto falha/404 (repo maestro-registry ainda pode não
  // existir) e como BASE do merge quando o remoto responde (remoto vence por id — permite
  // o registry real sobrepor/estender o bundled sem removê-lo). Opcional: ausência preserva
  // o comportamento anterior (sem bundled, sem merge) — retrocompat com os testes da F5.
  loadBundled?: () => CatalogIndex | null
  // lê um arquivo do bundled registry por caminho relativo (`${item.dir}/${rel}`); null se
  // não existir localmente — fetchItemFiles cai para fetchBin (HTTP) nesse caso.
  readBundledFile?: (rel: string) => Buffer | null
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
      const text = base.startsWith('file:')
        ? await this.deps.fetchText(`${base}/index.json`, base)
        : await this.deps.fetchText(`${base}/index.json`)
      const data: unknown = JSON.parse(text)
      const parsed = catalogIndexSchema.safeParse(data)
      if (!parsed.success) throw new Error('índice do registry inválido — verifique registryUrl')
      const merged = this.mergeWithBundled(parsed.data)
      this.deps.cache.setCache(base, merged, this.deps.now())
      return { index: merged, stale: false }
    } catch (e) {
      // offline/timeout ou índice inválido: mantém o cache anterior (stale) — sem cache,
      // cai pro bundled (o market nunca abre vazio); sem bundled também, propaga.
      if (cached) return { index: cached.index, stale: true }
      const bundled = this.tryLoadBundled()
      if (bundled) {
        this.deps.cache.setCache(base, bundled, this.deps.now())
        return { index: bundled, stale: true }
      }
      throw e instanceof Error ? e : new Error(String(e))
    }
  }

  private tryLoadBundled(): CatalogIndex | null {
    if (!this.deps.loadBundled) return null
    try { return this.deps.loadBundled() } catch { return null }
  }

  /** bundled é a BASE; itens do remoto com o mesmo id sobrepõem (remoto vence). Sem
   *  loadBundled (ou bundled ausente/inválido) devolve o remoto intacto. */
  private mergeWithBundled(remote: CatalogIndex): CatalogIndex {
    const bundled = this.tryLoadBundled()
    if (!bundled) return remote
    const byId = new Map(bundled.items.map((it) => [it.id, it]))
    for (const it of remote.items) byId.set(it.id, it)
    return { version: 1, updatedAt: remote.updatedAt, items: [...byId.values()] }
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
    if (safeRel(item.dir) == null) throw new Error('diretório do catálogo inválido')
    const bundled = this.tryLoadBundled()?.items.find((entry) => entry.id === item.id)
    const useLocal = !this.deps.loadBundled || isDeepStrictEqual(bundled, item)
    let total = 0
    const out: { rel: string; content: Buffer }[] = []
    for (const rel of item.files) {
      if (safeRel(rel) == null) throw new Error(`arquivo com caminho inválido: ${rel}`)
      const local = useLocal ? this.deps.readBundledFile?.(`${item.dir}/${rel}`) : null
      // Treat each path component as data under the configured source URL.
      const encoded = `${item.dir}/${rel}`.split(/[\\/]/).map(encodeURIComponent).join('/')
      const url = `${base}/${encoded}`
      const content = local ?? (base.startsWith('file:') ? await this.deps.fetchBin(url, base) : await this.deps.fetchBin(url))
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
