import { describe, it, expect } from 'vitest'
import { gridDims } from './gridMath'

describe('gridMath.gridDims', () => {
  it('grid vazio quando n<=0', () => {
    expect(gridDims(0)).toEqual({ cols: 0, rows: 0 })
    expect(gridDims(-1)).toEqual({ cols: 0, rows: 0 })
  })
  it('colunas automáticas com teto de 4', () => {
    expect(gridDims(1)).toEqual({ cols: 1, rows: 1 })
    expect(gridDims(2)).toEqual({ cols: 2, rows: 1 })
    expect(gridDims(3)).toEqual({ cols: 2, rows: 2 })
    expect(gridDims(4)).toEqual({ cols: 2, rows: 2 })
    expect(gridDims(5)).toEqual({ cols: 3, rows: 2 })
    expect(gridDims(6)).toEqual({ cols: 3, rows: 2 })
    expect(gridDims(7)).toEqual({ cols: 3, rows: 3 })
    expect(gridDims(9)).toEqual({ cols: 3, rows: 3 })
    expect(gridDims(10)).toEqual({ cols: 4, rows: 3 })
    expect(gridDims(12)).toEqual({ cols: 4, rows: 3 })
    expect(gridDims(16)).toEqual({ cols: 4, rows: 4 })
  })
})
