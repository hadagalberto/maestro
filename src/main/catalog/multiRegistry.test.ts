import { describe, it, expect, vi } from 'vitest'
import { MultiRegistry } from './multiRegistry'
import { DEFAULT_SOURCE_ID } from './registriesConfig'
import type { CatalogStore } from './catalogStore'
import type { CatalogIndex, CatalogItem } from '@shared/skills'
import type { RegistrySourceConfig } from '@shared/registries'

// fakeCache — mesmo espírito do fakeCache() de registryClient.test.ts (que usa `as never`
// no ponto de chamada), mas um MAPA real por baseUrl (o CatalogStore real da F8 também é um
// mapa — ver catalogStore.ts) porque aqui várias fontes/URLs convivem no mesmo cache. O cast
// pro tipo real fica aqui, uma vez só, em vez de em cada chamada.
function fakeCache(): CatalogStore {
  const byUrl = new Map<string, { index: CatalogIndex; fetchedAt: number }>()
  return {
    getCache: (baseUrl: string) => byUrl.get(baseUrl) ?? null,
    setCache: (baseUrl: string, index: CatalogIndex, fetchedAt: number) => { byUrl.set(baseUrl, { index, fetchedAt }) },
  } as unknown as CatalogStore
}

function item(id: string, over: Partial<CatalogItem> = {}): CatalogItem {
  return { id, name: id, description: '', version: '1.0.0', tags: [], clis: ['claude'], dir: `skills/${id}`, files: ['SKILL.md'], ...over }
}

function indexOf(items: CatalogItem[], updatedAt = '2026-01-01'): CatalogIndex {
  return { version: 1, updatedAt, items }
}

// fetchText/fetchBin roteados por url — simula N registries HTTP distintos com um único par
// de mocks (mesmo padrão de dado→resposta usado nos testes de RegistryClient).
function routedFetch(byUrl: Record<string, CatalogIndex | Error>) {
  const fetchText = vi.fn(async (url: string) => {
    const base = url.replace(/\/index\.json$/, '')
    const v = byUrl[base]
    if (v instanceof Error) throw v
    if (!v) throw new Error(`sem mock para ${base}`)
    return JSON.stringify(v)
  })
  const fetchBin = vi.fn(async () => Buffer.from('conteudo'))
  return { fetchText, fetchBin }
}

describe('MultiRegistry.index — merge/precedência/dedup', () => {
  it('funde índices de fontes distintas (sem colisão) preservando todos os itens', async () => {
    const sourceA: RegistrySourceConfig = { id: 'a', name: 'A', url: 'https://a.example', enabled: true }
    const sourceB: RegistrySourceConfig = { id: 'b', name: 'B', url: 'https://b.example', enabled: true }
    const { fetchText, fetchBin } = routedFetch({
      'https://a.example': indexOf([item('from-a')]),
      'https://b.example': indexOf([item('from-b')]),
    })
    const mr = new MultiRegistry(() => [sourceA, sourceB], { fetchText, fetchBin, now: () => 1, cache: fakeCache() })
    const r = await mr.index()
    expect(r.stale).toBe(false)
    expect(r.index.items.map((i) => i.id).sort()).toEqual(['from-a', 'from-b'])
  })

  it('colisão de id: a fonte MAIS À FRENTE na lista vence (precedência por ordem)', async () => {
    const sourceA: RegistrySourceConfig = { id: 'a', name: 'A', url: 'https://a.example', enabled: true }
    const sourceB: RegistrySourceConfig = { id: 'b', name: 'B', url: 'https://b.example', enabled: true }
    const { fetchText, fetchBin } = routedFetch({
      'https://a.example': indexOf([item('dup', { name: 'Versão A' })]),
      'https://b.example': indexOf([item('dup', { name: 'Versão B' })]),
    })
    const mr = new MultiRegistry(() => [sourceA, sourceB], { fetchText, fetchBin, now: () => 1, cache: fakeCache() })
    const r = await mr.index()
    expect(r.index.items).toHaveLength(1)
    expect(r.index.items[0]?.name).toBe('Versão A')

    // invertendo a ORDEM da lista (não o conteúdo) inverte o vencedor — confirma que é
    // precedência por posição, não por qualquer outro critério (ex.: ordem alfabética do id).
    const mrInverted = new MultiRegistry(() => [sourceB, sourceA], { fetchText, fetchBin, now: () => 1, cache: fakeCache() })
    const r2 = await mrInverted.index()
    expect(r2.index.items[0]?.name).toBe('Versão B')
  })

  it('fonte desabilitada é ignorada (nem entra no merge, nem é consultada)', async () => {
    const enabled: RegistrySourceConfig = { id: 'a', name: 'A', url: 'https://a.example', enabled: true }
    const disabled: RegistrySourceConfig = { id: 'b', name: 'B', url: 'https://b.example', enabled: false }
    const { fetchText, fetchBin } = routedFetch({ 'https://a.example': indexOf([item('from-a')]) })
    const mr = new MultiRegistry(() => [enabled, disabled], { fetchText, fetchBin, now: () => 1, cache: fakeCache() })
    const r = await mr.index()
    expect(r.index.items.map((i) => i.id)).toEqual(['from-a'])
    expect(fetchText).not.toHaveBeenCalledWith('https://b.example/index.json')
  })

  it('nenhuma fonte habilitada → índice vazio, stale:false (não lança)', async () => {
    const mr = new MultiRegistry(() => [], { fetchText: vi.fn(), fetchBin: vi.fn(), now: () => 1, cache: fakeCache() })
    const r = await mr.index()
    expect(r.index.items).toEqual([])
    expect(r.stale).toBe(false)
  })

  it('uma fonte indisponível (sem cache) não derruba as demais — stale sobe, itens das outras sobrevivem', async () => {
    const ok: RegistrySourceConfig = { id: 'a', name: 'A', url: 'https://a.example', enabled: true }
    const down: RegistrySourceConfig = { id: 'b', name: 'B', url: 'https://b.example', enabled: true }
    const { fetchText, fetchBin } = routedFetch({
      'https://a.example': indexOf([item('from-a')]),
      'https://b.example': new Error('network down'),
    })
    const mr = new MultiRegistry(() => [ok, down], { fetchText, fetchBin, now: () => 1, cache: fakeCache() })
    const r = await mr.index()
    expect(r.stale).toBe(true)
    expect(r.index.items.map((i) => i.id)).toEqual(['from-a'])
  })

  it('só a fonte DEFAULT_SOURCE_ID recebe o merge com o índice bundled', async () => {
    const bundled: CatalogIndex = indexOf([item('bundled-item')])
    const defaultSource: RegistrySourceConfig = { id: DEFAULT_SOURCE_ID, name: 'Maestro', url: 'https://d.example', enabled: true }
    const userSource: RegistrySourceConfig = { id: 'user-1', name: 'Fork', url: 'https://u.example', enabled: true }
    // ambas as fontes remotas falham (sem cache); só a 'default' tem loadBundled pra cair.
    const { fetchText, fetchBin } = routedFetch({
      'https://d.example': new Error('down'),
      'https://u.example': new Error('down'),
    })
    const mr = new MultiRegistry(() => [defaultSource, userSource], {
      fetchText, fetchBin, now: () => 1, cache: fakeCache(), loadBundled: () => bundled,
    })
    const r = await mr.index()
    expect(r.stale).toBe(true) // a fonte 'user-1' segue indisponível
    expect(r.index.items.map((i) => i.id)).toEqual(['bundled-item']) // só a 'default' caiu pro bundled
  })

  it('força re-busca em TODAS as fontes quando force=true (propaga o flag)', async () => {
    const a: RegistrySourceConfig = { id: 'a', name: 'A', url: 'https://a.example', enabled: true }
    const b: RegistrySourceConfig = { id: 'b', name: 'B', url: 'https://b.example', enabled: true }
    const { fetchText, fetchBin } = routedFetch({
      'https://a.example': indexOf([item('from-a')]),
      'https://b.example': indexOf([item('from-b')]),
    })
    const cache = fakeCache()
    const mr = new MultiRegistry(() => [a, b], { fetchText, fetchBin, now: () => 1, cache })
    await mr.index()
    expect(fetchText).toHaveBeenCalledTimes(2)
    await mr.index() // dentro do TTL — não deveria re-buscar
    expect(fetchText).toHaveBeenCalledTimes(2)
    await mr.index(true) // force — as 2 fontes re-buscam
    expect(fetchText).toHaveBeenCalledTimes(4)
  })
})

describe('MultiRegistry.fetchItemFiles', () => {
  it('downloads from the source that supplied the item when a higher-priority source is unavailable', async () => {
    const { fetchText, fetchBin } = routedFetch({ 'https://b.example': indexOf([item('from-b')]) })
    const sources = [
      { id: 'a', name: 'A', url: 'https://a.example', enabled: true },
      { id: 'b', name: 'B', url: 'https://b.example', enabled: true },
    ]
    const mr = new MultiRegistry(() => sources, { fetchText, fetchBin, now: () => 1, cache: fakeCache() })
    const { index } = await mr.index()
    expect(await mr.fetchItemFiles(index.items[0])).toEqual([{ rel: 'SKILL.md', content: Buffer.from('conteudo') }])
    expect(fetchBin).toHaveBeenCalledExactlyOnceWith('https://b.example/skills/from-b/SKILL.md')
    await expect(mr.fetchItemFiles({ ...index.items[0], dir: 'other' })).rejects.toThrow(/alterado/)
  })
  it('roteia pra fonte que de fato contém o item', async () => {
    const a: RegistrySourceConfig = { id: 'a', name: 'A', url: 'https://a.example', enabled: true }
    const b: RegistrySourceConfig = { id: 'b', name: 'B', url: 'https://b.example', enabled: true }
    const { fetchText } = routedFetch({
      'https://a.example': indexOf([item('from-a')]),
      'https://b.example': indexOf([item('from-b')]),
    })
    const fetchBin = vi.fn(async (url: string) => Buffer.from(`conteudo:${url}`))
    const mr = new MultiRegistry(() => [a, b], { fetchText, fetchBin, now: () => 1, cache: fakeCache() })
    const files = await mr.fetchItemFiles(item('from-b'))
    expect(fetchBin).toHaveBeenCalledWith('https://b.example/skills/from-b/SKILL.md')
    expect(files).toEqual([{ rel: 'SKILL.md', content: Buffer.from('conteudo:https://b.example/skills/from-b/SKILL.md') }])
  })

  it('lança quando nenhuma fonte está habilitada', async () => {
    const mr = new MultiRegistry(() => [], { fetchText: vi.fn(), fetchBin: vi.fn(), now: () => 1, cache: fakeCache() })
    await expect(mr.fetchItemFiles(item('x'))).rejects.toThrow(/nenhuma fonte/)
  })
})
