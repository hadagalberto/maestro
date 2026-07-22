import { describe, it, expect } from 'vitest'
import { cliKindOf } from './cliKind'

describe('cliKindOf', () => {
  it('reconhece claude', () => { expect(cliKindOf('claude')).toBe('claude') })
  it('reconhece claude.exe (Windows)', () => { expect(cliKindOf('claude.exe')).toBe('claude') })
  it('reconhece claude.cmd com path completo', () => { expect(cliKindOf('C:\\tools\\claude.cmd')).toBe('claude') })
  it('reconhece codex', () => { expect(cliKindOf('codex')).toBe('codex') })
  it('reconhece codex.exe com path posix', () => { expect(cliKindOf('/usr/local/bin/codex')).toBe('codex') })
  it('CLI desconhecido cai em other', () => { expect(cliKindOf('bash')).toBe('other') })
  it('gemini cai em other (v1 não tem leitor)', () => { expect(cliKindOf('gemini')).toBe('other') })
  it('case-insensitive', () => { expect(cliKindOf('CLAUDE.EXE')).toBe('claude') })
})
