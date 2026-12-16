import { describe, it, expect, vi, beforeEach } from 'vitest'

const files = new Map<string, string>()
vi.mock('node:fs/promises', () => ({
  writeFile: vi.fn(async (p: string, c: string) => { files.set(p, c) }),
}))
vi.mock('./files/readBoundedFile', () => ({
  readBoundedFile: async (p: string) => {
    const data = files.get(p)
    if (data === undefined) throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' })
    return Buffer.from(data, 'utf8')
  },
}))
import { loadMaestroConfig, scaffoldMaestroConfig } from './maestroConfig'

beforeEach(() => files.clear())

describe('loadMaestroConfig', () => {
  it('reports an unresolved YAML alias as a configuration problem', async () => {
    // YAML 1.2.2 section 7.1 requires a prior anchor for every alias.
    // https://yaml.org/spec/1.2.2/#71-alias-nodes
    files.set('/m.yml', 'version: 1\nprofiles: *unknown\n')
    expect(await loadMaestroConfig('/m.yml')).toMatchObject({
      ok: false, problems: [{ kind: 'syntax', message: expect.stringMatching(/alias/i) }],
    })
  })
  it('ausente -> {ok:absent}', async () => {
    expect(await loadMaestroConfig('/no.yml')).toEqual({ ok: 'absent' })
  })
  it('v1 atual parseia igual (profiles)', async () => {
    files.set('/m.yml', 'version: 1\nprofiles:\n  claude:\n    command: claude\n')
    const r = await loadMaestroConfig('/m.yml')
    expect(r.ok).toBe(true)
    if (r.ok === true) {
      expect(r.profiles.claude.command).toBe('claude')
      expect(r.defaultProfile).toBeUndefined()
    }
  })
  it('v1 com campos de agente preservados', async () => {
    files.set(
      '/m.yml',
      [
        'version: 1',
        'profiles:',
        '  queen:',
        '    command: claude',
        '    role: orchestrator',
        '    model: sonnet',
        '    effort: medium',
        '    skills:',
        '      - coord',
        '',
      ].join('\n'),
    )
    const r = await loadMaestroConfig('/m.yml')
    expect(r.ok).toBe(true)
    if (r.ok === true) {
      expect(r.profiles.queen).toMatchObject({
        command: 'claude',
        role: 'orchestrator',
        model: 'sonnet',
        effort: 'medium',
        skills: ['coord'],
      })
    }
  })
  it('v2 agents: normaliza para profiles (resto do app não vê agents)', async () => {
    files.set(
      '/m.yml',
      [
        'version: 2',
        'defaultProfile: scout',
        'agents:',
        '  scout:',
        '    command: claude',
        '    role: scout',
        '    model: haiku',
        '  worker:',
        '    command: codex',
        '    role: executor',
        '    effort: high',
        '',
      ].join('\n'),
    )
    const r = await loadMaestroConfig('/m.yml')
    expect(r.ok).toBe(true)
    if (r.ok === true) {
      expect(r.defaultProfile).toBe('scout')
      expect(Object.keys(r.profiles).sort()).toEqual(['scout', 'worker'])
      expect(r.profiles.scout).toMatchObject({ command: 'claude', role: 'scout', model: 'haiku' })
      expect(r.profiles.worker).toMatchObject({ command: 'codex', role: 'executor', effort: 'high' })
    }
  })
  it('v2 com profiles: (sem agents) continua válido', async () => {
    files.set('/m.yml', 'version: 2\nprofiles:\n  a:\n    command: codex\n')
    const r = await loadMaestroConfig('/m.yml')
    expect(r.ok).toBe(true)
    if (r.ok === true) expect(r.profiles.a.command).toBe('codex')
  })
  it('agents + profiles juntos -> problem schema', async () => {
    files.set(
      '/m.yml',
      'version: 2\nprofiles:\n  a:\n    command: claude\nagents:\n  b:\n    command: codex\n',
    )
    const r = await loadMaestroConfig('/m.yml')
    expect(r.ok).toBe(false)
    if (r.ok === false) {
      const p = r.problems.find((x) => x.kind === 'schema' && x.path.includes('agents'))
      expect(p).toBeDefined()
      if (p?.kind === 'schema') expect(p.message).toMatch(/profiles: OU agents/)
    }
  })
  it('agents em v1 -> problem (requer version: 2)', async () => {
    files.set('/m.yml', 'version: 1\nagents:\n  a:\n    command: claude\n')
    const r = await loadMaestroConfig('/m.yml')
    expect(r.ok).toBe(false)
    if (r.ok === false) {
      const p = r.problems.find(
        (x) => x.kind === 'schema' && x.path.includes('agents') && x.message.includes('version: 2'),
      )
      expect(p).toBeDefined()
    }
  })
  it('role inválido -> problem schema com path', async () => {
    files.set(
      '/m.yml',
      'version: 1\nprofiles:\n  claude:\n    command: claude\n    role: tyrant\n',
    )
    const r = await loadMaestroConfig('/m.yml')
    expect(r.ok).toBe(false)
    if (r.ok === false) {
      const p = r.problems[0]
      expect(p.kind).toBe('schema')
      if (p.kind === 'schema') {
        expect(p.path).toContain('claude')
        expect(p.path).toContain('role')
      }
    }
  })
  it('effort inválido -> problem schema com path', async () => {
    files.set(
      '/m.yml',
      'version: 2\nagents:\n  worker:\n    command: codex\n    effort: insane\n',
    )
    const r = await loadMaestroConfig('/m.yml')
    expect(r.ok).toBe(false)
    if (r.ok === false) {
      const p = r.problems[0]
      expect(p.kind).toBe('schema')
      if (p.kind === 'schema') {
        expect(p.path).toContain('worker')
        expect(p.path).toContain('effort')
      }
    }
  })
  it('erro de sintaxe -> problem syntax com linha', async () => {
    files.set('/m.yml', 'version: 1\nprofiles:\n  claude:\n   command: "unterminated\n')
    const r = await loadMaestroConfig('/m.yml')
    expect(r.ok).toBe(false)
    if (r.ok === false) expect(r.problems[0].kind).toBe('syntax')
  })
  it('erro de schema -> problem schema com path', async () => {
    files.set('/m.yml', 'version: 1\nprofiles:\n  claude:\n    args: []\n') // sem command
    const r = await loadMaestroConfig('/m.yml')
    expect(r.ok).toBe(false)
    if (r.ok === false) {
      const p = r.problems[0]
      expect(p.kind).toBe('schema')
      if (p.kind === 'schema') expect(p.path).toContain('claude')
    }
  })
  it('vazio -> problem', async () => {
    files.set('/m.yml', '\n')
    const r = await loadMaestroConfig('/m.yml')
    expect(r.ok).toBe(false)
  })
})

describe('scaffoldMaestroConfig', () => {
  it('escreve yaml v1 parseável de volta', async () => {
    await scaffoldMaestroConfig('/m.yml')
    const r = await loadMaestroConfig('/m.yml')
    expect(r.ok).toBe(true)
    if (r.ok === true) {
      expect(r.profiles.claude.command).toBe('claude')
      expect(r.profiles.codex.command).toBe('codex')
      expect(r.defaultProfile).toBe('claude')
    }
  })
  it('header documenta template v2 com role (starter continua v1)', async () => {
    await scaffoldMaestroConfig('/m.yml')
    const text = files.get('/m.yml')!
    expect(text).toMatch(/version:\s*1/)
    expect(text).toMatch(/profiles:/)
    expect(text).toMatch(/# version: 2/)
    expect(text).toMatch(/# agents:/)
    expect(text).toMatch(/#\s+role: orchestrator/)
  })
})
