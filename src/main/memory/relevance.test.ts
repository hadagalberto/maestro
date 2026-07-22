import { describe, it, expect } from 'vitest'
import { tokenize, relevantFacts, renderMemoryBlock } from './relevance'
import type { MemoryFact } from '@shared/memory'

function fact(over: Partial<MemoryFact> = {}): MemoryFact {
  return { id: over.id ?? 'id', text: over.text ?? 'texto', tags: over.tags ?? [], author: over.author ?? 'a', ts: over.ts ?? 1 }
}

describe('tokenize', () => {
  it('lowercase e split por não-alfanumérico', () => {
    expect(tokenize('Deploy via Coolify!')).toEqual(['deploy', 'via', 'coolify'])
  })
  it('descarta tokens curtos (<3 chars)', () => {
    expect(tokenize('a ir ok deploy')).toEqual(['deploy'])
  })
  it('descarta stopwords PT/EN mínimas', () => {
    expect(tokenize('isso é para você e the api')).not.toContain('para')
    expect(tokenize('the deploy and the build')).toEqual(['deploy', 'build'])
  })
  it('lida com acentos/unicode', () => {
    expect(tokenize('não é possível conectar à API')).toEqual(['possível', 'conectar', 'api'])
  })
})

describe('relevantFacts', () => {
  it('overlap de texto pontua', () => {
    const facts = [fact({ id: '1', text: 'o deploy é via Coolify' }), fact({ id: '2', text: 'nada a ver com isso' })]
    const r = relevantFacts(facts, 'preciso fazer o deploy agora')
    expect(r.map((f) => f.id)).toEqual(['1'])
  })
  it('tag casada pontua mais que overlap de texto', () => {
    const byTag = fact({ id: 'tag', text: 'texto qualquer sem relação', tags: ['coolify'], ts: 1 })
    const byText = fact({ id: 'text', text: 'usamos coolify pro deploy', tags: [], ts: 2 })
    const r = relevantFacts([byTag, byText], 'coolify')
    expect(r[0].id).toBe('tag') // 3 pontos (tag) > 2 pontos (texto)
  })
  it('score 0 fica de fora', () => {
    const facts = [fact({ id: '1', text: 'completamente sem relação nenhuma' })]
    const r = relevantFacts(facts, 'deploy coolify')
    expect(r).toHaveLength(0)
  })
  it('max é respeitado', () => {
    const facts = Array.from({ length: 20 }, (_, i) => fact({ id: `f${i}`, text: 'deploy via coolify', ts: i }))
    const r = relevantFacts(facts, 'deploy coolify', 3)
    expect(r).toHaveLength(3)
  })
  it('tag "sempre" entra incondicionalmente, mesmo com briefing vazio', () => {
    const always = fact({ id: 'always', text: 'nunca commitar em main', tags: ['sempre'] })
    const scored = fact({ id: 'scored', text: 'deploy via coolify' })
    const r = relevantFacts([always, scored], '')
    expect(r.map((f) => f.id)).toEqual(['always'])
  })
  it('"sempre" entra antes dos pontuados, respeitando max', () => {
    const always = fact({ id: 'always', text: 'nunca commitar em main', tags: ['sempre'] })
    const scored = fact({ id: 'scored', text: 'deploy via coolify' })
    const r = relevantFacts([always, scored], 'deploy coolify', 1)
    expect(r.map((f) => f.id)).toEqual(['always'])
  })
  it('nunca lança (briefing indefinido)', () => {
    expect(() => relevantFacts([fact()], undefined as unknown as string)).not.toThrow()
  })
})

describe('renderMemoryBlock', () => {
  it('vazio → string vazia', () => {
    expect(renderMemoryBlock([])).toBe('')
  })
  it('formato das linhas', () => {
    const f = fact({ text: 'deploy via Coolify', tags: ['deploy', 'infra'], author: 'agent-1', ts: Date.parse('2026-01-15T00:00:00Z') })
    const block = renderMemoryBlock([f])
    expect(block).toContain('## Memórias do projeto')
    expect(block).toContain('- [deploy,infra] deploy via Coolify (agent-1, 2026-01-15)')
  })
  it('sem tags: sem colchetes', () => {
    const f = fact({ text: 'algo sem tags', tags: [], author: 'user', ts: 0 })
    const block = renderMemoryBlock([f])
    expect(block).toContain('- algo sem tags (user, 1970-01-01)')
  })
  it('corta em maxChars preservando linhas completas e sinaliza omissões', () => {
    const facts = Array.from({ length: 50 }, (_, i) => fact({ id: `f${i}`, text: `fato numero ${i} com bastante texto de enchimento` }))
    const block = renderMemoryBlock(facts, 500)
    expect(block.length).toBeLessThanOrEqual(500 + 40) // linha de "omitidos" pode passar um pouco do corte
    expect(block).toMatch(/\(\+\d+ fatos omitidos\)$/)
  })
  it('nunca lança', () => {
    expect(() => renderMemoryBlock(null as unknown as MemoryFact[])).not.toThrow()
  })
})
