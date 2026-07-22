import { describe, it, expect } from 'vitest'
import { BUILTIN_RECIPES } from './builtinRecipes'
import { recipeInputSchema } from './schemas'

describe('BUILTIN_RECIPES', () => {
  it('tem as 3 receitas de referência', () => {
    expect(BUILTIN_RECIPES).toHaveLength(3)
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
})
