import { describe, it, expect, vi, beforeEach } from 'vitest'
import { createHash } from 'node:crypto'
import { RegistryClient } from './registryClient'
import type { CatalogIndex, CatalogItem } from '@shared/skills'

function fakeCache() {
  let cache: { index: CatalogIndex; fetchedAt: number; baseUrl: string } | null = null
  return {
    getCache: (baseUrl: string) => (cache && cache.baseUrl === baseUrl ? { index: cache.index, fetchedAt: cache.fetchedAt } : null),
    setCache: (baseUrl: string, index: CatalogIndex, fetchedAt: number) => { cache = { index, fetchedAt, baseUrl } },
  }
}

const item: CatalogItem = {
  id: 'git-worktrees', name: 'Git Worktrees', description: 'helpers for worktrees',
  version: '1.0.0', tags: ['git'], clis: ['claude'], dir: 'skills/git-worktrees',
  files: ['SKILL.md'],
}

const validIndex: CatalogIndex = { version: 1, updatedAt: '2026-01-01', items: [item] }

function client(over: Partial<{ fetchText: (url: string) => Promise<string>; fetchBin: (url: string) => Promise<Buffer>; now: () => number }> = {}) {
  const cache = fakeCache()
  const fetchText = over.fetchText ?? vi.fn().mockResolvedValue(JSON.stringify(validIndex))
  const fetchBin = over.fetchBin ?? vi.fn().mockResolvedValue(Buffer.from('body'))
  const now = over.now ?? (() => 1_000_000)
  const rc = new RegistryClient(() => 'https://reg.example', { fetchText, fetchBin, now, cache: cache as never })
  return { rc, fetchText, fetchBin, cache }
}

describe('RegistryClient.index', () => {
  it('busca e cacheia o índice válido', async () => {
    const { rc, fetchText } = client()
    const r = await rc.index()
    expect(r.stale).toBe(false)
    expect(r.index.items).toHaveLength(1)
    expect(fetchText).toHaveBeenCalledWith('https://reg.example/index.json')
  })

  it('TTL: segunda chamada dentro de 15min não re-busca', async () => {
    let t = 1_000_000
    const { rc, fetchText } = client({ now: () => t })
    await rc.index()
    t += 5 * 60 * 1000 // 5min depois
    await rc.index()
    expect(fetchText).toHaveBeenCalledTimes(1)
  })

  it('TTL expirado (>15min) → re-busca', async () => {
    let t = 1_000_000
    const { rc, fetchText } = client({ now: () => t })
    await rc.index()
    t += 16 * 60 * 1000
    await rc.index()
    expect(fetchText).toHaveBeenCalledTimes(2)
  })

  it('force=true sempre re-busca mesmo dentro do TTL', async () => {
    const { rc, fetchText } = client()
    await rc.index()
    await rc.index(true)
    expect(fetchText).toHaveBeenCalledTimes(2)
  })

  it('offline com cache → stale:true, devolve o cache antigo', async () => {
    let t = 1_000_000
    const fetchText = vi.fn()
      .mockResolvedValueOnce(JSON.stringify(validIndex))
      .mockRejectedValueOnce(new Error('network down'))
    const { rc } = client({ fetchText, now: () => t })
    await rc.index()
    t += 16 * 60 * 1000
    const r = await rc.index()
    expect(r.stale).toBe(true)
    expect(r.index.items).toHaveLength(1)
  })

  it('offline sem cache → throw', async () => {
    const fetchText = vi.fn().mockRejectedValue(new Error('network down'))
    const { rc } = client({ fetchText })
    await expect(rc.index()).rejects.toThrow('network down')
  })

  it('índice inválido (zod falha) com cache → mantém cache anterior, stale:true', async () => {
    let t = 1_000_000
    const fetchText = vi.fn()
      .mockResolvedValueOnce(JSON.stringify(validIndex))
      .mockResolvedValueOnce(JSON.stringify({ garbage: true }))
    const { rc } = client({ fetchText, now: () => t })
    await rc.index()
    t += 16 * 60 * 1000
    const r = await rc.index()
    expect(r.stale).toBe(true)
    expect(r.index.items).toHaveLength(1)
  })

  it('índice inválido sem cache → throw amigável', async () => {
    const fetchText = vi.fn().mockResolvedValue(JSON.stringify({ garbage: true }))
    const { rc } = client({ fetchText })
    await expect(rc.index()).rejects.toThrow(/inválido/)
  })
})

describe('RegistryClient.search', () => {
  it('filtra por substring em id/name/description/tags (case-insensitive)', async () => {
    const { rc } = client()
    expect((await rc.search('WORKTREE')).map((i) => i.id)).toEqual(['git-worktrees'])
    expect((await rc.search('helpers')).map((i) => i.id)).toEqual(['git-worktrees'])
    expect((await rc.search('git')).map((i) => i.id)).toEqual(['git-worktrees'])
    expect(await rc.search('nada-a-ver')).toEqual([])
  })

  it('filtra por CLI compatível', async () => {
    const { rc } = client()
    expect((await rc.search('', 'claude')).map((i) => i.id)).toEqual(['git-worktrees'])
    expect(await rc.search('', 'gemini')).toEqual([])
  })
})

describe('RegistryClient.fetchItemFiles', () => {
  it('baixa cada arquivo do item', async () => {
    const { rc, fetchBin } = client()
    const files = await rc.fetchItemFiles(item)
    expect(files).toEqual([{ rel: 'SKILL.md', content: Buffer.from('body') }])
    expect(fetchBin).toHaveBeenCalledWith('https://reg.example/skills/git-worktrees/SKILL.md')
  })

  it('rejeita rel path perigoso antes de baixar', async () => {
    const { rc, fetchBin } = client()
    const evil: CatalogItem = { ...item, files: ['../escape.txt'] }
    await expect(rc.fetchItemFiles(evil)).rejects.toThrow(/inválido/)
    expect(fetchBin).not.toHaveBeenCalled()
  })

  it('aborta quando um arquivo excede o cap de 512KB', async () => {
    const fetchBin = vi.fn().mockResolvedValue(Buffer.alloc(512 * 1024 + 1))
    const { rc } = client({ fetchBin })
    await expect(rc.fetchItemFiles(item)).rejects.toThrow(/512KB/)
  })

  it('aborta quando o total excede o cap de 2MB (cada arquivo abaixo do cap de 512KB)', async () => {
    const chunk = Buffer.alloc(500 * 1024) // < 512KB por arquivo
    const fetchBin = vi.fn().mockResolvedValue(chunk)
    const multi: CatalogItem = { ...item, files: ['a.txt', 'b.txt', 'c.txt', 'd.txt', 'e.txt'] } // 5*500KB > 2MB
    const { rc } = client({ fetchBin })
    await expect(rc.fetchItemFiles(multi)).rejects.toThrow(/2MB/)
  })

  it('verifica sha256 quando declarado; mismatch aborta', async () => {
    const content = Buffer.from('body')
    const good = createHash('sha256').update(content).digest('hex')
    const { rc } = client({ fetchBin: vi.fn().mockResolvedValue(content) })
    const withSha: CatalogItem = { ...item, sha256: { 'SKILL.md': good } }
    await expect(rc.fetchItemFiles(withSha)).resolves.toEqual([{ rel: 'SKILL.md', content }])

    const badSha: CatalogItem = { ...item, sha256: { 'SKILL.md': 'deadbeef' } }
    const { rc: rc2 } = client({ fetchBin: vi.fn().mockResolvedValue(content) })
    await expect(rc2.fetchItemFiles(badSha)).rejects.toThrow(/sha256/)
  })
})

// core (marketplace unificado) — fallback pro index bundled (resources/registry/index.json
// via loadBundled) quando o remoto falha/404 (repo maestro-registry pode ainda não existir),
// merge remoto+bundled (remoto vence por id) quando o remoto responde, e leitura local dos
// arquivos do item bundled (readBundledFile) sem round-trip HTTP.
describe('RegistryClient — fallback/merge com index bundled', () => {
  const bundledItem: CatalogItem = {
    id: 'code-reviewer', name: 'Code Reviewer', description: 'agente de review', version: '1.0.0',
    tags: [], clis: ['claude'], dir: 'agents/code-reviewer', files: ['agent.md'], type: 'agent',
  }
  const bundledIndex: CatalogIndex = { version: 1, updatedAt: '2026-01-01', items: [bundledItem] }

  it('checks the item directory before requesting files and escapes URL components', async () => {
    const { rc, fetchBin } = client()
    await expect(rc.fetchItemFiles({ ...item, dir: '../sibling' })).rejects.toThrow(/inválido/)
    expect(fetchBin).not.toHaveBeenCalled()
    await rc.fetchItemFiles({ ...item, dir: 'skills/%2e%2e', files: ['what #1.md'] })
    // A literal percent must be encoded before URL parsing, and # is part of the filename.
    expect(fetchBin).toHaveBeenCalledExactlyOnceWith('https://reg.example/skills/%252e%252e/what%20%231.md')
  })

  it('downloads a remote update even if a bundled file has the same relative path', async () => {
    const fetchBin = vi.fn(async () => Buffer.from('remote'))
    const rc = new RegistryClient(() => 'https://reg.example', {
      fetchText: vi.fn(), fetchBin, now: () => 1, cache: fakeCache() as never,
      loadBundled: () => bundledIndex, readBundledFile: () => Buffer.from('bundled'),
    })
    expect(await rc.fetchItemFiles({ ...bundledItem, version: '2' }))
      .toEqual([{ rel: 'agent.md', content: Buffer.from('remote') }])
  })

  it('remoto falha e sem cache → cai pro bundled (stale:true) — market nunca abre vazio', async () => {
    const fetchText = vi.fn().mockRejectedValue(new Error('network down'))
    const cache = fakeCache()
    const rc = new RegistryClient(() => 'https://reg.example', {
      fetchText, fetchBin: vi.fn(), now: () => 1, cache: cache as never,
      loadBundled: () => bundledIndex,
    })
    const r = await rc.index()
    expect(r.stale).toBe(true)
    expect(r.index.items.map((i) => i.id)).toEqual(['code-reviewer'])
  })

  it('loadBundled indisponível/lança → comportamento antigo preservado (propaga o erro)', async () => {
    const fetchText = vi.fn().mockRejectedValue(new Error('network down'))
    const cache = fakeCache()
    const rc = new RegistryClient(() => 'https://reg.example', {
      fetchText, fetchBin: vi.fn(), now: () => 1, cache: cache as never,
      loadBundled: () => { throw new Error('resource ausente') },
    })
    await expect(rc.index()).rejects.toThrow('network down')
  })

  it('remoto responde → merge com o bundled; item remoto com o MESMO id vence', async () => {
    const remoteOverride: CatalogItem = { ...item, name: 'Git Worktrees (remoto)' }
    const remoteIndex: CatalogIndex = { version: 1, updatedAt: '2026-02-01', items: [remoteOverride] }
    const fetchText = vi.fn().mockResolvedValue(JSON.stringify(remoteIndex))
    const cache = fakeCache()
    const rc = new RegistryClient(() => 'https://reg.example', {
      fetchText, fetchBin: vi.fn(), now: () => 1, cache: cache as never,
      loadBundled: () => bundledIndex,
    })
    const r = await rc.index()
    expect(r.stale).toBe(false)
    expect(r.index.items.map((i) => i.id).sort()).toEqual(['code-reviewer', 'git-worktrees'])
    expect(r.index.items.find((i) => i.id === 'git-worktrees')?.name).toBe('Git Worktrees (remoto)')
  })

  it('fetchItemFiles lê do bundled local via readBundledFile sem round-trip HTTP', async () => {
    const fetchBin = vi.fn()
    const rc = new RegistryClient(() => 'https://reg.example', {
      fetchText: vi.fn(), fetchBin, now: () => 1, cache: fakeCache() as never,
      readBundledFile: (rel) => (rel === 'agents/code-reviewer/agent.md' ? Buffer.from('local content') : null),
    })
    const files = await rc.fetchItemFiles(bundledItem)
    expect(files).toEqual([{ rel: 'agent.md', content: Buffer.from('local content') }])
    expect(fetchBin).not.toHaveBeenCalled()
  })
})
