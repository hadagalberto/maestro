import { describe, it, expect } from 'vitest'
import { estimateTokensOut } from './estimator'

describe('estimateTokensOut', () => {
  it('0 bytes → 0 tokens', () => { expect(estimateTokensOut(0)).toBe(0) })
  it('4 bytes → 1 token', () => { expect(estimateTokensOut(4)).toBe(1) })
  it('arredonda para cima (Math.ceil)', () => { expect(estimateTokensOut(5)).toBe(2) })
  it('escala linear ~4 bytes/token', () => { expect(estimateTokensOut(4000)).toBe(1000) })
})
