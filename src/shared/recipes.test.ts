import { describe, it, expect } from 'vitest'
import { materializeIntake } from './recipes'
import type { Recipe } from './recipes'

function recipe(intake: Recipe['intake']): Recipe {
  return {
    id: 'r1', name: 'R', mode: 'squad', roster: [{ role: 'orchestrator' }], intake, gates: [],
    createdAt: 1, updatedAt: 1,
  }
}

describe('materializeIntake', () => {
  it('usa value pré-preenchido quando não há override', () => {
    const r = recipe([{ id: 'a', label: 'A', value: 'x' }])
    const res = materializeIntake(r)
    expect(res).toEqual({ ok: true, intake: 'A: x' })
  })

  it('override vence value', () => {
    const r = recipe([{ id: 'a', label: 'A', value: 'default' }])
    const res = materializeIntake(r, { a: 'override' })
    expect(res).toEqual({ ok: true, intake: 'A: override' })
  })

  it('required (default true) sem value nem override → missing', () => {
    const r = recipe([{ id: 'a', label: 'A' }])
    const res = materializeIntake(r)
    expect(res).toEqual({ ok: false, missing: ['a'] })
  })

  it('required:false sem value → omitido da saída, sem falhar', () => {
    const r = recipe([{ id: 'a', label: 'A', required: false }, { id: 'b', label: 'B', value: 'y' }])
    const res = materializeIntake(r)
    expect(res).toEqual({ ok: true, intake: 'B: y' })
  })

  it('múltiplos campos required faltando → lista todos os ids', () => {
    const r = recipe([{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }])
    const res = materializeIntake(r)
    expect(res).toEqual({ ok: false, missing: ['a', 'b'] })
  })

  it('sem campos de intake → intake vazio ok', () => {
    const r = recipe([])
    expect(materializeIntake(r)).toEqual({ ok: true, intake: '' })
  })
})
