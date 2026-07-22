import { describe, it, expect, vi, beforeEach } from 'vitest'

const { mockStore, data } = vi.hoisted(() => {
  const data: Record<string, unknown> = {}
  const mockStore = { get: (k: string) => data[k], set: vi.fn((k: string, v: unknown) => { data[k] = v }) }
  return { mockStore, data }
})
vi.mock('electron-store', () => ({ default: vi.fn(function () { return mockStore }) }))
import { MemoryStore } from './memoryStore'

beforeEach(() => { for (const k of Object.keys(data)) delete data[k]; mockStore.set.mockClear() })

describe('MemoryStore', () => {
  it('write + list por projeto, isolamento entre roots', () => {
    const s = new MemoryStore()
    const f = s.write('/a', { text: 'deploy é via Coolify', author: 'agent' })
    expect(f.text).toBe('deploy é via Coolify')
    expect(f.tags).toEqual([])
    expect(s.list('/a')).toHaveLength(1)
    expect(s.list('/b')).toHaveLength(0) // outro projeto isolado
  })

  it('ordena mais recentes primeiro (ts desc)', () => {
    const s = new MemoryStore()
    const now = 1000
    vi.spyOn(Date, 'now').mockReturnValueOnce(now).mockReturnValueOnce(now + 10)
    s.write('/a', { text: 'primeiro fato', author: 'a' })
    s.write('/a', { text: 'segundo fato', author: 'a' })
    const list = s.list('/a')
    expect(list[0].text).toBe('segundo fato')
    expect(list[1].text).toBe('primeiro fato')
  })

  it('normaliza tags: lowercase, dedup, cap 8', () => {
    const s = new MemoryStore()
    const f = s.write('/a', {
      text: 'x',
      author: 'a',
      tags: ['Deploy', 'deploy', ' Prod ', 'a', 'b', 'c', 'd', 'e', 'f', 'g'],
    })
    expect(f.tags).toEqual(['deploy', 'prod', 'a', 'b', 'c', 'd', 'e', 'f'])
    expect(f.tags).toHaveLength(8)
    expect(f.tags).not.toContain('')
  })

  it('dedup por texto normalizado: mescla tags, atualiza ts/author, não duplica', () => {
    const s = new MemoryStore()
    vi.spyOn(Date, 'now').mockReturnValueOnce(1000).mockReturnValueOnce(2000)
    const f1 = s.write('/a', { text: 'A API X exige o header Y', author: 'agent1', tags: ['api'] })
    const f2 = s.write('/a', { text: '  a api x   exige o header y  ', author: 'agent2', tags: ['header'] })
    expect(f2.id).toBe(f1.id)
    expect(f2.ts).toBe(2000)
    expect(f2.author).toBe('agent2')
    expect(f2.tags.sort()).toEqual(['api', 'header'])
    expect(s.list('/a')).toHaveLength(1)
  })

  it('cap de 1000 fatos: grava 1010 → 1000, mais antigos caem', () => {
    const s = new MemoryStore()
    for (let i = 0; i < 1010; i++) s.write('/a', { text: `fato ${i}`, author: 'a' })
    const list = s.list('/a')
    expect(list).toHaveLength(1000)
    expect(list.some((f) => f.text === 'fato 0')).toBe(false)
    expect(list.some((f) => f.text === 'fato 1009')).toBe(true)
  })

  it('remove é idempotente', () => {
    const s = new MemoryStore()
    const f = s.write('/a', { text: 'x', author: 'a' })
    s.remove('/a', f.id)
    expect(s.list('/a')).toHaveLength(0)
    expect(() => s.remove('/a', f.id)).not.toThrow()
    expect(() => s.remove('/a', 'ghost')).not.toThrow()
  })

  it('texto vazio pós-trim lança', () => {
    const s = new MemoryStore()
    expect(() => s.write('/a', { text: '   ', author: 'a' })).toThrow('texto vazio')
  })

  it('search por query: tokeniza e ranqueia por overlap', () => {
    const s = new MemoryStore()
    vi.spyOn(Date, 'now').mockReturnValueOnce(1000).mockReturnValueOnce(2000).mockReturnValueOnce(3000)
    s.write('/a', { text: 'o deploy é feito via Coolify', author: 'a' })
    s.write('/a', { text: 'a API X exige o header Y', author: 'a' })
    s.write('/a', { text: 'deploy e build usam Coolify no pipeline', author: 'a' })
    const r = s.search('/a', { query: 'deploy coolify' })
    expect(r.map((f) => f.text)).toContain('o deploy é feito via Coolify')
    expect(r.map((f) => f.text)).toContain('deploy e build usam Coolify no pipeline')
    expect(r.map((f) => f.text)).not.toContain('a API X exige o header Y')
    // ambos os fatos batem os mesmos 2 tokens da query (mesmo score) — desempate por ts
    // desc (mais recente primeiro, e o fato "pipeline" foi gravado depois)
    expect(r[0].text).toBe('deploy e build usam Coolify no pipeline')
  })

  it('search por tags: AND entre as tags pedidas', () => {
    const s = new MemoryStore()
    s.write('/a', { text: 'f1', author: 'a', tags: ['deploy', 'prod'] })
    s.write('/a', { text: 'f2', author: 'a', tags: ['deploy'] })
    s.write('/a', { text: 'f3', author: 'a', tags: ['prod'] })
    const r = s.search('/a', { tags: ['deploy', 'prod'] })
    expect(r.map((f) => f.text)).toEqual(['f1'])
  })

  it('search combinado (query + tags)', () => {
    const s = new MemoryStore()
    s.write('/a', { text: 'deploy via Coolify', author: 'a', tags: ['deploy'] })
    s.write('/a', { text: 'deploy manual via SSH', author: 'a', tags: ['legacy'] })
    const r = s.search('/a', { query: 'deploy', tags: ['deploy'] })
    expect(r.map((f) => f.text)).toEqual(['deploy via Coolify'])
  })

  it('query só com stopwords/tokens curtos: sem tokens úteis → trata como ausente (não retorna [])', () => {
    const s = new MemoryStore()
    s.write('/a', { text: 'o deploy é feito via Coolify', author: 'a' })
    s.write('/a', { text: 'a API X exige o header Y', author: 'a' })
    const r = s.search('/a', { query: 'the e da' })
    expect(r).toHaveLength(2) // sem filtro de texto — equivalente a list(root) respeitando limit
    expect(r).not.toEqual([])
  })

  it('search sem filtros → list(root); limit default 20, máx 50', () => {
    const s = new MemoryStore()
    for (let i = 0; i < 30; i++) s.write('/a', { text: `fato ${i}`, author: 'a' })
    expect(s.search('/a', {})).toHaveLength(20)
    expect(s.search('/a', { limit: 5 })).toHaveLength(5)
    expect(s.search('/a', { limit: 200 })).toHaveLength(30) // clamp a 50, mas só existem 30
    for (let i = 30; i < 60; i++) s.write('/a', { text: `fato ${i}`, author: 'a' })
    expect(s.search('/a', { limit: 200 })).toHaveLength(50) // clamp a 50
  })
})
