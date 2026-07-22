import { describe, it, expect } from 'vitest'
import { priceFor, costUsd } from './pricing'

describe('priceFor', () => {
  it('opus', () => { expect(priceFor('claude-opus-4-1')).toEqual({ inPerMTok: 5, outPerMTok: 25, cacheWritePerMTok: 6.25, cacheReadPerMTok: 0.5 }) })
  it('sonnet', () => { expect(priceFor('claude-sonnet-5')).toEqual({ inPerMTok: 3, outPerMTok: 15, cacheWritePerMTok: 3.75, cacheReadPerMTok: 0.3 }) })
  it('sonnet variantes (4-5, 4-6)', () => {
    expect(priceFor('claude-sonnet-4-5-20250929')).not.toBeNull()
    expect(priceFor('claude-sonnet-4-6')).not.toBeNull()
  })
  it('haiku', () => { expect(priceFor('claude-haiku-4')).toEqual({ inPerMTok: 1, outPerMTok: 5, cacheWritePerMTok: 1.25, cacheReadPerMTok: 0.1 }) })
  it('fable', () => { expect(priceFor('claude-fable-5')).toEqual({ inPerMTok: 10, outPerMTok: 50, cacheWritePerMTok: 12.5, cacheReadPerMTok: 1 }) })
  it('mythos', () => { expect(priceFor('claude-mythos-5')).not.toBeNull() })
  it('desconhecido → null (gpt/codex)', () => {
    expect(priceFor('gpt-5')).toBeNull()
    expect(priceFor('o1-mini')).toBeNull()
    expect(priceFor('modelo-totalmente-novo')).toBeNull()
  })
})

describe('costUsd', () => {
  it('custo composto com cache write/read', () => {
    const totals = { tokensIn: 1_000_000, tokensOut: 1_000_000, cacheRead: 1_000_000, cacheWrite: 1_000_000 }
    const c = costUsd('claude-sonnet-5', totals)
    expect(c).toBeCloseTo(3 + 15 + 0.3 + 3.75, 5)
  })
  it('modelo desconhecido → null (nunca inventa preço)', () => {
    expect(costUsd('gpt-5', { tokensIn: 100, tokensOut: 100, cacheRead: 0, cacheWrite: 0 })).toBeNull()
  })
  it('zero tokens → custo zero (não null)', () => {
    expect(costUsd('claude-sonnet-5', { tokensIn: 0, tokensOut: 0, cacheRead: 0, cacheWrite: 0 })).toBe(0)
  })
})
