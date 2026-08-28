import { describe, it, expect } from 'vitest'
import { BUILTIN_RECIPES } from './builtinRecipes'
import { recipeInputSchema } from './schemas'

describe('BUILTIN_RECIPES', () => {
  const EXPECTED_IDS = [
    'builtin-site-factory',
    'builtin-auditoria-seguranca',
    'builtin-autopilot',
    'builtin-triagem-bug',
    'builtin-feature-vertical',
    'builtin-investigacao',
    'builtin-review-pr',
    'builtin-refactor-seguro',
    'builtin-cobertura-testes',
    'builtin-docs-release',
    'builtin-ops-ci',
  ] as const

  it('tem as 11 receitas de referência (3 originais + 8 cobrindo tipos do harness)', () => {
    expect(BUILTIN_RECIPES).toHaveLength(EXPECTED_IDS.length)
  })

  it('ids estáveis prefixados builtin-', () => {
    for (const r of BUILTIN_RECIPES) expect(r.id).toMatch(/^builtin-/)
  })

  it('todas marcadas builtin:true', () => {
    for (const r of BUILTIN_RECIPES) expect(r.builtin).toBe(true)
  })

  it('todas passam no recipeInputSchema', () => {
    for (const r of BUILTIN_RECIPES) {
      const result = recipeInputSchema.safeParse(r)
      expect(result.success, `${r.id}: ${JSON.stringify(result.success ? null : result.error.issues)}`).toBe(true)
    }
  })

  it('squad ⇒ exatamente 1 orchestrator no roster', () => {
    for (const r of BUILTIN_RECIPES) {
      if (r.mode !== 'squad') continue
      expect(r.roster.filter((e) => e.role === 'orchestrator')).toHaveLength(1)
    }
  })

  it('ids não se repetem entre as receitas', () => {
    const ids = BUILTIN_RECIPES.map((r) => r.id)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('builtin-autopilot instrui o maestro a entregar um cron_create', () => {
    const autopilot = BUILTIN_RECIPES.find((r) => r.id === 'builtin-autopilot')!
    expect(autopilot.description ?? '').toMatch(/cron_create/)
  })

  it('cobre os ids canônicos esperados (originais + tipos do harness)', () => {
    const ids = new Set(BUILTIN_RECIPES.map((r) => r.id))
    for (const id of EXPECTED_IDS) expect(ids.has(id), id).toBe(true)
  })

  it('toda receita squad tem intake, gates e roster ≥2', () => {
    for (const r of BUILTIN_RECIPES) {
      expect(r.intake.length, r.id).toBeGreaterThan(0)
      expect(r.gates.length, r.id).toBeGreaterThan(0)
      expect(r.roster.length, r.id).toBeGreaterThanOrEqual(2)
    }
  })
})
