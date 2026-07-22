import { describe, it, expect } from 'vitest'
import { recipeInputSchema, cronActionSchema, cronCreateArgs } from './schemas'

const baseRoster = [{ role: 'orchestrator' as const }]

describe('recipeInputSchema', () => {
  it('aceita receita free mínima', () => {
    const r = recipeInputSchema.safeParse({ name: 'R', mode: 'free', roster: [{ role: 'executor' }] })
    expect(r.success).toBe(true)
  })

  it('squad exige exatamente 1 orchestrator — 0 orchestrators falha', () => {
    const r = recipeInputSchema.safeParse({ name: 'R', mode: 'squad', roster: [{ role: 'executor' }] })
    expect(r.success).toBe(false)
  })

  it('squad exige exatamente 1 orchestrator — 2 orchestrators falha', () => {
    const r = recipeInputSchema.safeParse({
      name: 'R', mode: 'squad', roster: [{ role: 'orchestrator' }, { role: 'orchestrator' }],
    })
    expect(r.success).toBe(false)
  })

  it('squad com exatamente 1 orchestrator passa', () => {
    const r = recipeInputSchema.safeParse({ name: 'R', mode: 'squad', roster: baseRoster })
    expect(r.success).toBe(true)
  })

  it('roster vazio é rejeitado (min 1)', () => {
    const r = recipeInputSchema.safeParse({ name: 'R', mode: 'free', roster: [] })
    expect(r.success).toBe(false)
  })
})

describe('cronActionSchema (discriminated union)', () => {
  it('aceita action recipe', () => {
    const r = cronActionSchema.safeParse({ kind: 'recipe', recipeId: 'builtin-autopilot' })
    expect(r.success).toBe(true)
  })

  it('aceita action mission', () => {
    const r = cronActionSchema.safeParse({
      kind: 'mission',
      missionInput: { name: 'M', mode: 'free', intake: 'x' },
    })
    expect(r.success).toBe(true)
  })

  it('rejeita kind desconhecido', () => {
    const r = cronActionSchema.safeParse({ kind: 'bogus' })
    expect(r.success).toBe(false)
  })

  it('cronCreateArgs completo válido', () => {
    const r = cronCreateArgs.safeParse({
      name: 'diário', schedule: '0 7 * * *', action: { kind: 'recipe', recipeId: 'x' },
    })
    expect(r.success).toBe(true)
  })
})
