import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { BriefingInjector } from './briefing'

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

const PASTE = (b: string) => `\x1b[200~${b}\x1b[201~\r`

describe('BriefingInjector', () => {
  it('injeta após o primeiro output + quietMs de silêncio (bracketed paste + \\r)', () => {
    const write = vi.fn()
    const b = new BriefingInjector({ write, quietMs: 1200, maxWaitMs: 8000 })
    b.inject('m', 'olá\nmundo')
    expect(write).not.toHaveBeenCalled()
    b.noteData('m')                 // primeiro output
    vi.advanceTimersByTime(1199)
    expect(write).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(write).toHaveBeenCalledWith('m', PASTE('olá\nmundo'))
  })

  it('output contínuo reinicia a janela de silêncio', () => {
    const write = vi.fn()
    const b = new BriefingInjector({ write, quietMs: 1000, maxWaitMs: 8000 })
    b.inject('m', 'x')
    b.noteData('m'); vi.advanceTimersByTime(600)
    b.noteData('m'); vi.advanceTimersByTime(600)  // reinicia — ainda não injeta
    expect(write).not.toHaveBeenCalled()
    vi.advanceTimersByTime(400)
    expect(write).toHaveBeenCalledOnce()
  })

  it('fallback maxWaitMs injeta mesmo sem nenhum output', () => {
    const write = vi.fn()
    const b = new BriefingInjector({ write, quietMs: 1200, maxWaitMs: 8000 })
    b.inject('m', 'brief')
    vi.advanceTimersByTime(8000)
    expect(write).toHaveBeenCalledWith('m', PASTE('brief'))
  })

  it('injeta só uma vez (quiet + maxWait não duplicam)', () => {
    const write = vi.fn()
    const b = new BriefingInjector({ write, quietMs: 1000, maxWaitMs: 5000 })
    b.inject('m', 'brief')
    b.noteData('m')
    vi.advanceTimersByTime(1000)   // injeta via quiet
    vi.advanceTimersByTime(5000)   // maxWait já não dispara
    expect(write).toHaveBeenCalledTimes(1)
  })

  it('dispose cancela injeções pendentes', () => {
    const write = vi.fn()
    const b = new BriefingInjector({ write, maxWaitMs: 8000 })
    b.inject('m', 'brief')
    b.dispose()
    vi.advanceTimersByTime(8000)
    expect(write).not.toHaveBeenCalled()
  })
})
