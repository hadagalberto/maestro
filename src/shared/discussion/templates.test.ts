import { describe, it, expect } from 'vitest'
import { assignRoles, buildFlow } from './templates'

describe('assignRoles', () => {
  it('decision: pro/con + panelist', () => {
    expect(assignRoles('decision', ['a', 'b', 'c']).map((p) => p.role)).toEqual(['pro', 'con', 'panelist'])
  })
  it('review: defender/attacker', () => {
    expect(assignRoles('review', ['a', 'b']).map((p) => p.role)).toEqual(['defender', 'attacker'])
  })
  it('brainstorm: todos ideator', () => {
    expect(assignRoles('brainstorm', ['a', 'b']).every((p) => p.role === 'ideator')).toBe(true)
  })
  it('dev-squad: builder-N', () => {
    expect(assignRoles('dev-squad', ['a', 'b']).map((p) => p.role)).toEqual(['builder-1', 'builder-2'])
  })
})

describe('buildFlow', () => {
  it('decision tem fase de diverge, rebut (repeat) e decisão (synthesize decision)', () => {
    const flow = buildFlow('decision', assignRoles('decision', ['a', 'b']))
    expect(flow.kind).toBe('decision')
    expect(flow.phases.some((p) => p.synthesize?.card === 'decision')).toBe(true)
    expect(flow.phases.some((p) => p.repeat)).toBe(true)
  })
  it('plan: product+eng paralelo e synthesize plan', () => {
    const flow = buildFlow('plan', assignRoles('plan', ['a', 'b']))
    expect(flow.phases.some((p) => p.synthesize?.card === 'plan')).toBe(true)
  })
  it('custom: fase all + synthesize note', () => {
    const flow = buildFlow('custom', assignRoles('custom', ['a', 'b']))
    expect(flow.phases.length).toBeGreaterThanOrEqual(2)
  })
  it('decision tem gate approval na fase rebut', () => {
    const flow = buildFlow('decision', assignRoles('decision', ['a', 'b']))
    expect(flow.phases.find((p) => p.id === 'rebut')!.gate).toBe('approval')
  })
  it('dev-squad tem gate approval na fase split', () => {
    const flow = buildFlow('dev-squad', assignRoles('dev-squad', ['a', 'b']))
    expect(flow.phases.find((p) => p.id === 'split')!.gate).toBe('approval')
  })
  it('demais templates não têm gate', () => {
    for (const kind of ['brainstorm', 'review', 'plan', 'custom'] as const) {
      const flow = buildFlow(kind, assignRoles(kind, ['a', 'b']))
      expect(flow.phases.every((p) => p.gate == null)).toBe(true)
    }
    // e nas fases fora do gate de decision/dev-squad também não
    expect(buildFlow('decision', assignRoles('decision', ['a', 'b'])).phases.filter((p) => p.gate).map((p) => p.id)).toEqual(['rebut'])
    expect(buildFlow('dev-squad', assignRoles('dev-squad', ['a', 'b'])).phases.filter((p) => p.gate).map((p) => p.id)).toEqual(['split'])
  })
})
