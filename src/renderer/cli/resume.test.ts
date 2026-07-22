import { describe, it, expect } from 'vitest'
import { resumeArgs, resumeIdFromSessionFile } from './resume'

describe('resumeIdFromSessionFile', () => {
  it('claude: extrai o uuid do basename do jsonl', () => {
    expect(resumeIdFromSessionFile('claude', 'C:\\Users\\x\\.claude\\projects\\slug\\abc-123.jsonl')).toBe('abc-123')
    expect(resumeIdFromSessionFile('claude', '/home/x/.claude/projects/slug/def-456.jsonl')).toBe('def-456')
  })
  it('não-claude ou sem arquivo → null', () => {
    expect(resumeIdFromSessionFile('codex', '/x/y.jsonl')).toBeNull()
    expect(resumeIdFromSessionFile('estimate', undefined)).toBeNull()
    expect(resumeIdFromSessionFile('claude', undefined)).toBeNull()
  })
})

describe('resumeArgs', () => {
  it('claude com resumeId → --resume <id>', () => {
    expect(resumeArgs('claude', 'abc-123')).toEqual(['--resume', 'abc-123'])
    expect(resumeArgs('C:\\bin\\claude.exe', 'abc-123')).toEqual(['--resume', 'abc-123'])
  })
  it('sem resumeId → vazio', () => {
    expect(resumeArgs('claude', undefined)).toEqual([])
  })
  it('codex e desconhecidos → vazio (TODO codex subcomando)', () => {
    expect(resumeArgs('codex', 'abc')).toEqual([])
    expect(resumeArgs('bash', 'abc')).toEqual([])
  })
})
