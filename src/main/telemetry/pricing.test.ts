import { describe, it, expect } from 'vitest'
import { priceFor, costUsd } from './pricing'

describe('priceFor', () => {
  const p = (inPerMTok: number, outPerMTok: number, cacheWritePerMTok: number, cacheReadPerMTok: number) =>
    ({ inPerMTok, outPerMTok, cacheWritePerMTok, cacheReadPerMTok })

  it('opus 5.5 (modelo padrão atual) é precificado', () => {
    expect(priceFor('claude-opus-5-5')).toEqual(p(4, 20, 5, 0.2))
  })
  it('opus 5', () => { expect(priceFor('claude-opus-5')).toEqual(p(5, 25, 6.25, 0.5)) })
  it('opus 4.5–4.8', () => {
    for (const id of ['claude-opus-4-5', 'claude-opus-4-5-20251101', 'claude-opus-4-6', 'claude-opus-4-7', 'claude-opus-4-8']) {
      expect(priceFor(id), id).toEqual(p(5, 25, 6.25, 0.5))
    }
  })
  it('opus 4 / 4.1 (preço antigo; sufixo de data não vira versão)', () => {
    expect(priceFor('claude-opus-4-1')).toEqual(p(15, 75, 18.75, 1.5))
    expect(priceFor('claude-opus-4-1-20250805')).toEqual(p(15, 75, 18.75, 1.5))
    expect(priceFor('claude-opus-4-20250514')).toEqual(p(15, 75, 18.75, 1.5))
  })
  it('sonnet 5.5 e 5', () => {
    expect(priceFor('claude-sonnet-5-5')).toEqual(p(2, 10, 2.5, 0.1))
    expect(priceFor('claude-sonnet-5')).toEqual(p(2, 10, 2.5, 0.2))
  })
  it('sonnet 4.x', () => {
    expect(priceFor('claude-sonnet-4-6')).toEqual(p(3, 15, 3.75, 0.3))
    expect(priceFor('claude-sonnet-4-5-20250929')).toEqual(p(3, 15, 3.75, 0.3))
  })
  it('haiku 5.5 e 4.5', () => {
    expect(priceFor('claude-haiku-5-5')).toEqual(p(0.1, 0.5, 0.125, 0.01))
    expect(priceFor('claude-haiku-4-5-20251001')).toEqual(p(1, 5, 1.25, 0.1))
  })
  it('fable/mythos por versão', () => {
    expect(priceFor('claude-fable-5-2')).toEqual(p(8, 40, 10, 0.2))
    expect(priceFor('claude-mythos-5-2')).toEqual(p(8, 40, 10, 0.2))
    expect(priceFor('claude-fable-5-1')).toEqual(p(10, 50, 12.5, 0.25))
    expect(priceFor('claude-fable-5')).toEqual(p(10, 50, 12.5, 1))
    expect(priceFor('claude-mythos-5')).toEqual(p(10, 50, 12.5, 1))
  })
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
    expect(c).toBeCloseTo(2 + 10 + 0.2 + 2.5, 5)
  })
  it('modelo desconhecido → null (nunca inventa preço)', () => {
    expect(costUsd('gpt-5', { tokensIn: 100, tokensOut: 100, cacheRead: 0, cacheWrite: 0 })).toBeNull()
  })
  it('zero tokens → custo zero (não null)', () => {
    expect(costUsd('claude-sonnet-5', { tokensIn: 0, tokensOut: 0, cacheRead: 0, cacheWrite: 0 })).toBe(0)
  })
})
