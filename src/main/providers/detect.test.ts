import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('which', () => ({ default: { sync: vi.fn() } }))
import which from 'which'
import { detectClis } from './detect'
import { KNOWN_CLIS, CLI_MODELS } from '@shared/providers'

const whichSync = (which as unknown as { sync: ReturnType<typeof vi.fn> }).sync

beforeEach(() => whichSync.mockReset())

describe('detectClis', () => {
  it('marca present:true com modelos estáticos quando o which acha o binário', () => {
    whichSync.mockImplementation((cmd: string) => (cmd === 'claude' ? 'C:\\bin\\claude.cmd' : null))
    const list = detectClis()
    const claude = list.find((c) => c.cli === 'claude')
    expect(claude).toEqual({ cli: 'claude', present: true, models: [...CLI_MODELS.claude] })
  })

  it('marca present:false sem campo models quando o which não acha nada', () => {
    whichSync.mockReturnValue(null)
    const list = detectClis()
    for (const c of list) {
      expect(c.present).toBe(false)
      expect(c.models).toBeUndefined()
    }
  })

  it('cobre todos os KNOWN_CLIS, um item por CLI', () => {
    whichSync.mockReturnValue(null)
    const list = detectClis()
    expect(list.map((c) => c.cli)).toEqual([...KNOWN_CLIS])
  })

  it('devolve cópia da lista estática (mutar o resultado não afeta CLI_MODELS)', () => {
    whichSync.mockImplementation((cmd: string) => (cmd === 'codex' ? '/usr/bin/codex' : null))
    const list = detectClis()
    const codex = list.find((c) => c.cli === 'codex')!
    codex.models!.push('mutated')
    expect(CLI_MODELS.codex).not.toContain('mutated')
  })
})
