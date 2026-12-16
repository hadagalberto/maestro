import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, rmSync, readFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import {
  BriefingInjector,
  prepareBriefingPayload,
  BRIEFING_INLINE_MAX,
} from './briefing'

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

const PASTE = (b: string) => `\x1b[200~${b}\x1b[201~\r`

describe('prepareBriefingPayload', () => {
  it('curto: header ANSI + corpo', () => {
    const { paste, filePath, nudge } = prepareBriefingPayload('olá mundo')
    expect(filePath).toBeUndefined()
    expect(paste).toContain('\x1b[1;36m[Maestro]\x1b[0m')
    expect(paste).toContain('olá mundo')
    expect(nudge).toMatch(/AGORA/)
  })

  it('longo com cwd + role worker: arquivo + prompt curto de tarefa', () => {
    const dir = mkdtempSync(join(tmpdir(), 'maestro-brief-'))
    try {
      const long = 'x'.repeat(BRIEFING_INLINE_MAX + 80)
      const { paste, filePath, nudge } = prepareBriefingPayload(long, { cwd: dir, role: 'worker' })
      expect(filePath).toBeDefined()
      expect(existsSync(filePath!)).toBe(true)
      expect(readFileSync(filePath!, 'utf8').length).toBeGreaterThan(BRIEFING_INLINE_MAX)
      expect(paste.length).toBeLessThan(400)
      expect(paste).toMatch(/handoff_submit/)
      expect(paste).toMatch(/\.maestro\/briefings\//)
      expect(nudge).toMatch(/handoff_submit/)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('vazio → paste vazio', () => {
    expect(prepareBriefingPayload('   ').paste).toBe('')
  })
})

describe('BriefingInjector', () => {
  it('disposes a nudge between the wake keystroke and the delayed paste', () => {
    const write = vi.fn()
    const injector = new BriefingInjector({ write, maxWaitMs: 100, nudgeMs: 100 })
    injector.inject('pane', 'fixture')
    vi.advanceTimersByTime(200)
    expect(write).toHaveBeenCalledTimes(2)
    injector.dispose()
    vi.advanceTimersByTime(200)
    expect(write).toHaveBeenCalledTimes(2)
  })
  it('espera quietMs após primeiro output antes de injetar', () => {
    const write = vi.fn()
    const b = new BriefingInjector({ write, quietMs: 2200, maxWaitMs: 16_000, nudgeMs: 60_000 })
    b.inject('m', 'olá\nmundo')
    expect(write).not.toHaveBeenCalled()
    b.noteData('m')
    vi.advanceTimersByTime(2199)
    expect(write).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    const expected = prepareBriefingPayload('olá\nmundo').paste
    expect(write).toHaveBeenCalledWith('m', PASTE(expected))
  })

  it('fallback maxWaitMs injeta sem output', () => {
    const write = vi.fn()
    const b = new BriefingInjector({ write, quietMs: 2200, maxWaitMs: 5000, nudgeMs: 60_000 })
    b.inject('m', 'brief')
    vi.advanceTimersByTime(5000)
    const expected = prepareBriefingPayload('brief').paste
    expect(write).toHaveBeenCalledWith('m', PASTE(expected))
  })

  it('nudge se sem output após inject', () => {
    const write = vi.fn()
    const b = new BriefingInjector({ write, quietMs: 100, maxWaitMs: 5000, nudgeMs: 500 })
    b.inject('m', 'brief')
    b.noteData('m')
    vi.advanceTimersByTime(100) // inject
    expect(write).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(500) // nudge: \r
    expect(write).toHaveBeenCalledWith('m', '\r')
    vi.advanceTimersByTime(200) // nudge paste
    expect(write.mock.calls.length).toBeGreaterThanOrEqual(3)
    expect(String(write.mock.calls.at(-1)?.[1])).toMatch(/AGORA/)
  })

  it('output após inject cancela nudge', () => {
    const write = vi.fn()
    const b = new BriefingInjector({ write, quietMs: 100, maxWaitMs: 5000, nudgeMs: 500 })
    b.inject('m', 'brief')
    b.noteData('m')
    vi.advanceTimersByTime(100)
    expect(write).toHaveBeenCalledTimes(1)
    b.noteData('m') // worker engajou
    vi.advanceTimersByTime(1000)
    expect(write).toHaveBeenCalledTimes(1) // sem nudge
  })

  it('dispose cancela pendentes', () => {
    const write = vi.fn()
    const b = new BriefingInjector({ write, maxWaitMs: 8000 })
    b.inject('m', 'brief')
    b.dispose()
    vi.advanceTimersByTime(20_000)
    expect(write).not.toHaveBeenCalled()
  })
})
