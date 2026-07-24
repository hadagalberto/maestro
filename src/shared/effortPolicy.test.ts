import { describe, it, expect } from 'vitest'
import { effortFor, EFFORT_BY_COMPLEXITY } from './effortPolicy'

describe('effortFor', () => {
  it('mapa base por complexidade (sem tags, sem clamp)', () => {
    expect(effortFor('trivial', [], 'minimal', 'xhigh')).toBe('minimal')
    expect(effortFor('simples', [], 'minimal', 'xhigh')).toBe('low')
    expect(effortFor('media', [], 'minimal', 'xhigh')).toBe('medium')
    expect(effortFor('complexa', [], 'minimal', 'xhigh')).toBe('high')
    expect(effortFor('fronteira', [], 'minimal', 'xhigh')).toBe('xhigh')
  })

  it('risco:alto sobe 1 nível e nunca fica abaixo de high', () => {
    expect(effortFor('trivial', ['risco:alto'], 'minimal', 'xhigh')).toBe('high')
    expect(effortFor('media', ['risco:alto'], 'minimal', 'xhigh')).toBe('high')
    expect(effortFor('complexa', ['risco:alto'], 'minimal', 'xhigh')).toBe('xhigh')
  })

  it('fanout desce 1 nível', () => {
    expect(effortFor('media', ['fanout'], 'minimal', 'xhigh')).toBe('low')
    expect(effortFor('trivial', ['fanout'], 'minimal', 'xhigh')).toBe('minimal') // já no piso da escala
  })

  it('risco:alto + fanout juntos: risco aplica primeiro, fanout desce depois (ordem fixa §5.3)', () => {
    // media(2) → risco:alto → max(3, idx(high)=3) = high(3) → fanout → -1 = medium(2)
    expect(effortFor('media', ['risco:alto', 'fanout'], 'minimal', 'xhigh')).toBe('medium')
  })

  it('clamp em [floor, ceil] da HarnessEntry', () => {
    expect(effortFor('fronteira', [], 'minimal', 'medium')).toBe('medium') // teto do tipo
    expect(effortFor('trivial', [], 'high', 'xhigh')).toBe('high') // piso do tipo
  })

  it('clamp aplica depois dos ajustes de tag', () => {
    // fronteira(4) + risco:alto → max(5,3)=5 (fora da escala, clamp interno já resolve) → xhigh,
    // clamp no floor..ceil do tipo (minimal..medium) força para o teto medium
    expect(effortFor('fronteira', ['risco:alto'], 'minimal', 'medium')).toBe('medium')
  })

  it('determinismo: mesma entrada, mesma saída', () => {
    const a = effortFor('complexa', ['risco:alto'], 'low', 'xhigh')
    const b = effortFor('complexa', ['risco:alto'], 'low', 'xhigh')
    expect(a).toBe(b)
  })

  it('EFFORT_BY_COMPLEXITY cobre as 5 faixas do design §5.2', () => {
    expect(EFFORT_BY_COMPLEXITY).toEqual({
      trivial: 'minimal', simples: 'low', media: 'medium', complexa: 'high', fronteira: 'xhigh',
    })
  })
})
