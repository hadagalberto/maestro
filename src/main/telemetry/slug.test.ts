import { describe, it, expect } from 'vitest'
import { resolve } from 'node:path'
import { claudeProjectSlug, claudeProjectsDir, codexSessionsDir } from './slug'

describe('claudeProjectSlug', () => {
  it('caso real verificado: E:\\source\\source\\repos\\Terminal', () => {
    expect(claudeProjectSlug('E:\\source\\source\\repos\\Terminal')).toBe('E--source-source-repos-Terminal')
  })
  it('caso real verificado: path com _ e .claude', () => {
    expect(claudeProjectSlug('C:\\Users\\hadag_e58citx\\.claude')).toBe('C--Users-hadag-e58citx--claude')
  })
  it('path POSIX', () => {
    expect(claudeProjectSlug('/home/x/proj')).toBe(resolve('/home/x/proj').replace(/[^a-zA-Z0-9]/g, '-'))
  })
})

describe('claudeProjectsDir / codexSessionsDir', () => {
  it('usa override MAESTRO_TELEMETRY_CLAUDE_ROOT quando presente', () => {
    expect(claudeProjectsDir({ MAESTRO_TELEMETRY_CLAUDE_ROOT: '/fixtures/claude' })).toBe('/fixtures/claude')
  })
  it('usa override MAESTRO_TELEMETRY_CODEX_ROOT quando presente', () => {
    expect(codexSessionsDir({ MAESTRO_TELEMETRY_CODEX_ROOT: '/fixtures/codex' })).toBe('/fixtures/codex')
  })
  it('respeita CLAUDE_CONFIG_DIR quando não há override', () => {
    const dir = claudeProjectsDir({ CLAUDE_CONFIG_DIR: '/custom/.claude' })
    expect(dir.replace(/\\/g, '/')).toBe('/custom/.claude/projects')
  })
  it('respeita CODEX_HOME quando não há override', () => {
    const dir = codexSessionsDir({ CODEX_HOME: '/custom/.codex' })
    expect(dir.replace(/\\/g, '/')).toBe('/custom/.codex/sessions')
  })
  it('default sem env aponta para homedir()/.claude/projects', () => {
    expect(claudeProjectsDir({})).toMatch(/[\\/]\.claude[\\/]projects$/)
  })
})
