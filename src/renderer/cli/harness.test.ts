import { describe, it, expect } from 'vitest'
import { harnessInject } from './harness'
import type { ResolvedHarness } from '@shared/agents'

const empty: ResolvedHarness = {}

describe('harnessInject', () => {
  it('sem model/effort/role → vazio', () => {
    expect(harnessInject('claude', empty)).toEqual({ args: [], env: {} })
    expect(harnessInject('codex', empty)).toEqual({ args: [], env: {} })
  })

  it('CLI desconhecido → no-op silencioso', () => {
    expect(
      harnessInject('bash', { role: 'orchestrator', model: 'opus', effort: 'high' }),
    ).toEqual({ args: [], env: {} })
  })

  it('caminho absoluto + extensão → resolve o kind', () => {
    const r = harnessInject('C:\\bin\\claude.exe', { model: 'sonnet', role: 'orchestrator' })
    expect(r.args).toEqual([
      '--model', 'sonnet',
      '--disallowedTools', 'Bash,Edit,Write,NotebookEdit',
      '--allowedTools', 'mcp__maestro__*,Read,Grep,Glob,Skill,TodoWrite,WebSearch,WebFetch',
    ])
  })

  // ── claude ──────────────────────────────────────────────────────────────

  describe('claude', () => {
    it('model → --model', () => {
      expect(harnessInject('claude', { model: 'opus' }).args).toEqual(['--model', 'opus'])
    })

    it('effort → env MAX_THINKING_TOKENS (mapa provisório)', () => {
      expect(harnessInject('claude', { effort: 'minimal' }).env).toEqual({ MAX_THINKING_TOKENS: '1024' })
      expect(harnessInject('claude', { effort: 'low' }).env).toEqual({ MAX_THINKING_TOKENS: '4096' })
      expect(harnessInject('claude', { effort: 'medium' }).env).toEqual({ MAX_THINKING_TOKENS: '8192' })
      expect(harnessInject('claude', { effort: 'high' }).env).toEqual({ MAX_THINKING_TOKENS: '16384' })
      expect(harnessInject('claude', { effort: 'xhigh' }).env).toEqual({ MAX_THINKING_TOKENS: '31999' })
    })

    it('orchestrator/scout → --disallowedTools com Bash', () => {
      const tools = 'Bash,Edit,Write,NotebookEdit'
      expect(harnessInject('claude', { role: 'orchestrator' }).args).toEqual([
        '--disallowedTools', tools,
        '--allowedTools', 'mcp__maestro__*,Read,Grep,Glob,Skill,TodoWrite,WebSearch,WebFetch',
      ])
      expect(harnessInject('claude', { role: 'scout' }).args).toEqual([
        '--disallowedTools', tools,
        '--allowedTools', 'mcp__maestro__*,Read,Grep,Glob,Skill,TodoWrite,WebSearch,WebFetch',
      ])
    })

    it('reviewer → --disallowedTools sem Bash (liberado p/ testes)', () => {
      expect(harnessInject('claude', { role: 'reviewer' }).args).toEqual([
        '--disallowedTools', 'Edit,Write,NotebookEdit',
        '--allowedTools', 'mcp__maestro__*,Read,Grep,Glob,Skill,TodoWrite,WebSearch,WebFetch',
      ])
    })

    it('executor → sem flags restritivas, mas Queen liberada (model/effort ok)', () => {
      const r = harnessInject('claude', { role: 'executor', model: 'sonnet', effort: 'low' })
      expect(r.args).toEqual(['--model', 'sonnet', '--allowedTools', 'mcp__maestro__*,Read,Grep,Glob,Skill,TodoWrite,WebSearch,WebFetch'])
      expect(r.env).toEqual({ MAX_THINKING_TOKENS: '4096' })
      expect(r.suppressYolo).toBeUndefined()
    })

    it('role restritivo NÃO marca suppressYolo (coexiste com yolo)', () => {
      expect(harnessInject('claude', { role: 'orchestrator' }).suppressYolo).toBeUndefined()
    })

    it('model + effort + role juntos', () => {
      const r = harnessInject('claude', {
        role: 'orchestrator',
        model: 'opus',
        effort: 'high',
      })
      expect(r.args).toEqual([
        '--model', 'opus',
        '--disallowedTools', 'Bash,Edit,Write,NotebookEdit',
        '--allowedTools', 'mcp__maestro__*,Read,Grep,Glob,Skill,TodoWrite,WebSearch,WebFetch',
      ])
      expect(r.env).toEqual({ MAX_THINKING_TOKENS: '16384' })
    })
  })

  // ── codex ───────────────────────────────────────────────────────────────

  describe('codex', () => {
    it('model → -m', () => {
      expect(harnessInject('codex', { model: 'o3' }).args).toEqual(['-m', 'o3'])
    })

    it('effort → -c model_reasoning_effort', () => {
      expect(harnessInject('codex', { effort: 'high' }).args).toEqual([
        '-c', 'model_reasoning_effort="high"',
      ])
    })

    it('role restritivo → --sandbox read-only + suppressYolo', () => {
      for (const role of ['orchestrator', 'scout', 'reviewer'] as const) {
        const r = harnessInject('codex', { role })
        expect(r.args).toEqual(['--sandbox', 'read-only'])
        expect(r.suppressYolo).toBe(true)
      }
    })

    it('executor → sem sandbox / sem suppressYolo', () => {
      const r = harnessInject('codex', { role: 'executor', model: 'o3' })
      expect(r.args).toEqual(['-m', 'o3'])
      expect(r.suppressYolo).toBeUndefined()
    })

    it('model + effort + orchestrator', () => {
      const r = harnessInject('codex', { role: 'orchestrator', model: 'o3', effort: 'medium' })
      expect(r.args).toEqual([
        '-m', 'o3',
        '-c', 'model_reasoning_effort="medium"',
        '--sandbox', 'read-only',
      ])
      expect(r.suppressYolo).toBe(true)
    })
  })

  // ── gemini ──────────────────────────────────────────────────────────────

  describe('gemini', () => {
    it('model → -m; effort e role no-op', () => {
      const r = harnessInject('gemini', {
        role: 'orchestrator',
        model: 'gemini-2.5-pro',
        effort: 'high',
      })
      expect(r).toEqual({ args: ['-m', 'gemini-2.5-pro'], env: {} })
    })
  })

  // ── opencode ────────────────────────────────────────────────────────────

  describe('opencode', () => {
    it('model → --model', () => {
      expect(harnessInject('opencode', { model: 'anthropic/claude' }).args).toEqual([
        '--model', 'anthropic/claude',
      ])
    })

    it('orchestrator/scout → OPENCODE_PERMISSION edit+bash deny', () => {
      const perm = '{"edit":"deny","bash":"deny"}'
      expect(harnessInject('opencode', { role: 'orchestrator' }).env).toEqual({
        OPENCODE_PERMISSION: perm,
      })
      expect(harnessInject('opencode', { role: 'scout' }).env).toEqual({
        OPENCODE_PERMISSION: perm,
      })
    })

    it('reviewer → OPENCODE_PERMISSION só edit deny', () => {
      expect(harnessInject('opencode', { role: 'reviewer' }).env).toEqual({
        OPENCODE_PERMISSION: '{"edit":"deny"}',
      })
    })

    it('executor → sem env de role', () => {
      expect(harnessInject('opencode', { role: 'executor' })).toEqual({ args: [], env: {} })
    })

    it('sem suppressYolo (só codex marca)', () => {
      expect(harnessInject('opencode', { role: 'orchestrator' }).suppressYolo).toBeUndefined()
    })
  })

  // ── amp / antigravity ───────────────────────────────────────────────────

  describe('amp / antigravity', () => {
    it('tudo no-op (só camada Queen)', () => {
      const h: ResolvedHarness = { role: 'orchestrator', model: 'x', effort: 'high' }
      expect(harnessInject('amp', h)).toEqual({ args: [], env: {} })
      expect(harnessInject('antigravity', h)).toEqual({ args: [], env: {} })
      expect(harnessInject('agy', h)).toEqual({ args: [], env: {} })
    })
  })
})
