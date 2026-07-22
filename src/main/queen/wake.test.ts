import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { WakeWriter } from './wake'

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

describe('WakeWriter', () => {
  it('escreve 1 linha + \\r no primeiro wake (submit imediato)', () => {
    const write = vi.fn()
    const w = new WakeWriter({ write, isRunning: () => true })
    const ok = w.wake('orch', '[maestro] handoff recebido')
    expect(ok).toBe(true)
    expect(write).toHaveBeenCalledWith('orch', '[maestro] handoff recebido\r')
  })

  it('sanitiza multi-linha para 1 linha', () => {
    const write = vi.fn()
    const w = new WakeWriter({ write, isRunning: () => true })
    w.wake('orch', 'linha1\nlinha2\r\n  com   espaços')
    expect(write).toHaveBeenCalledWith('orch', 'linha1 linha2 com espaços\r')
  })

  it('descarta (false) e não escreve se o pane não está running', () => {
    const write = vi.fn()
    const w = new WakeWriter({ write, isRunning: () => false })
    expect(w.wake('dead', 'oi')).toBe(false)
    expect(write).not.toHaveBeenCalled()
  })

  it('serializa wakes consecutivos com gap (não intercala duas entregas)', () => {
    const write = vi.fn()
    const w = new WakeWriter({ write, isRunning: () => true, gapMs: 150 })
    w.wake('orch', 'um')
    w.wake('orch', 'dois')
    // o primeiro sai já; o segundo só após o gap
    expect(write).toHaveBeenCalledTimes(1)
    expect(write).toHaveBeenLastCalledWith('orch', 'um\r')
    vi.advanceTimersByTime(150)
    expect(write).toHaveBeenCalledTimes(2)
    expect(write).toHaveBeenLastCalledWith('orch', 'dois\r')
  })

  it('descarta o enfileirado se o pane morre antes do flush', () => {
    const write = vi.fn()
    let alive = true
    const w = new WakeWriter({ write, isRunning: () => alive, gapMs: 150 })
    w.wake('orch', 'um')
    w.wake('orch', 'dois')
    alive = false
    vi.advanceTimersByTime(150)
    // só o primeiro (imediato) foi escrito
    expect(write).toHaveBeenCalledTimes(1)
  })
})
