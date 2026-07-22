import { describe, it, expect } from 'vitest'
import { mergeProfiles } from './profileMerge'

const presets = { shell: { command: 'bash', color: '#111' }, claude: { command: 'claude' } }

describe('mergeProfiles', () => {
  it('inclui presets quando não há global/projeto', () => {
    const out = mergeProfiles(presets, {}, {})
    const ids = out.map((p) => p.id).sort()
    expect(ids).toContain('claude'); expect(ids).toContain('shell')
    expect(out.find((p) => p.id === 'claude')!.source).toBe('preset')
  })
  it('global sobrescreve preset; projeto sobrescreve global', () => {
    const out = mergeProfiles(presets, { claude: { command: 'claude-global' } }, { claude: { command: 'claude-proj' } })
    const c = out.find((p) => p.id === 'claude')!
    expect(c.command).toBe('claude-proj'); expect(c.source).toBe('project')
  })
  it('disabled remove o perfil do resultado', () => {
    const out = mergeProfiles(presets, {}, { shell: { command: 'bash', disabled: true } })
    expect(out.find((p) => p.id === 'shell')).toBeUndefined()
  })
  it('name default = id e args default = []', () => {
    const out = mergeProfiles({ x: { command: 'x' } }, {}, {})
    const x = out.find((p) => p.id === 'x')!
    expect(x.name).toBe('x'); expect(x.args).toEqual([])
  })
  it('toProfile copia role/model/effort/skills do entry', () => {
    const out = mergeProfiles({}, {
      scout: {
        command: 'claude',
        role: 'scout',
        model: 'sonnet',
        effort: 'low',
        skills: ['web-search', 'read'],
      },
    }, {})
    const s = out.find((p) => p.id === 'scout')!
    expect(s.role).toBe('scout')
    expect(s.model).toBe('sonnet')
    expect(s.effort).toBe('low')
    expect(s.skills).toEqual(['web-search', 'read'])
    expect(s.source).toBe('global')
  })
  it('campos de agente ausentes ficam undefined (retrocompat)', () => {
    const out = mergeProfiles({ shell: { command: 'bash' } }, {}, {})
    const s = out.find((p) => p.id === 'shell')!
    expect(s.role).toBeUndefined()
    expect(s.model).toBeUndefined()
    expect(s.effort).toBeUndefined()
    expect(s.skills).toBeUndefined()
  })
  it('projeto sobrescreve role/model/effort/skills do global', () => {
    const out = mergeProfiles(
      {},
      { agent: { command: 'claude', role: 'executor', model: 'opus', effort: 'high', skills: ['a'] } },
      { agent: { command: 'claude', role: 'reviewer', model: 'sonnet', effort: 'minimal', skills: ['b', 'c'] } },
    )
    const a = out.find((p) => p.id === 'agent')!
    expect(a.source).toBe('project')
    expect(a.role).toBe('reviewer')
    expect(a.model).toBe('sonnet')
    expect(a.effort).toBe('minimal')
    expect(a.skills).toEqual(['b', 'c'])
  })
})
