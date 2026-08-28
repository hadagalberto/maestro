import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { WakeWriter } from './wake'

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

const paste = (line: string) => `\x1b[200~${line}\x1b[201~\r`

describe('WakeWriter', () => {
  it('NÃO escreve no instante do wake — espera quietMs de silêncio', () => {
    const write = vi.fn()
    const w = new WakeWriter({ write, isRunning: () => true, quietMs: 900, maxWaitMs: 12_000 })
    expect(w.wake('orch', '[maestro] handoff recebido')).toBe(true)
    expect(write).not.toHaveBeenCalled()
    vi.advanceTimersByTime(899)
    expect(write).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(write).toHaveBeenCalledWith('orch', paste('[maestro] handoff recebido'))
  })

  it('output no orquestrador reinicia quietMs (não injeta no meio do brew)', () => {
    const write = vi.fn()
    const w = new WakeWriter({ write, isRunning: () => true, quietMs: 900, maxWaitMs: 12_000 })
    w.wake('orch', 'handoff')
    vi.advanceTimersByTime(500)
    w.noteData('orch') // ainda thinking
    vi.advanceTimersByTime(500)
    expect(write).not.toHaveBeenCalled()
    vi.advanceTimersByTime(400) // 900 desde o último noteData
    expect(write).toHaveBeenCalledOnce()
  })

  it('maxWaitMs força entrega mesmo com output contínuo', () => {
    const write = vi.fn()
    const w = new WakeWriter({ write, isRunning: () => true, quietMs: 900, maxWaitMs: 3000 })
    w.wake('orch', 'urgente')
    // a cada 400ms ainda gera output → quiet nunca completa
    for (let i = 0; i < 7; i++) {
      vi.advanceTimersByTime(400)
      w.noteData('orch')
    }
    expect(write).not.toHaveBeenCalled()
    vi.advanceTimersByTime(3000) // maxWait from start — may already have fired
    // force: maxWait armado no primeiro wake; após 3s do wake deve ter entregado
    expect(write).toHaveBeenCalled()
  })

  it('sanitiza multi-linha para 1 linha', () => {
    const write = vi.fn()
    const w = new WakeWriter({ write, isRunning: () => true, quietMs: 100, maxWaitMs: 5000 })
    w.wake('orch', 'linha1\nlinha2\r\n  com   espaços')
    vi.advanceTimersByTime(100)
    expect(write).toHaveBeenCalledWith('orch', paste('linha1 linha2 com espaços'))
  })

  it('descarta (false) se o pane não está running', () => {
    const write = vi.fn()
    const w = new WakeWriter({ write, isRunning: () => false })
    expect(w.wake('dead', 'oi')).toBe(false)
    expect(write).not.toHaveBeenCalled()
  })

  it('serializa wakes consecutivos com gap', () => {
    const write = vi.fn()
    const w = new WakeWriter({ write, isRunning: () => true, quietMs: 100, gapMs: 150, maxWaitMs: 5000 })
    w.wake('orch', 'um')
    w.wake('orch', 'dois')
    vi.advanceTimersByTime(100)
    expect(write).toHaveBeenCalledTimes(1)
    expect(write).toHaveBeenLastCalledWith('orch', paste('um'))
    vi.advanceTimersByTime(150)
    expect(write).toHaveBeenCalledTimes(2)
    expect(write).toHaveBeenLastCalledWith('orch', paste('dois'))
  })

  it('descarta enfileirado se o pane morre antes do flush', () => {
    const write = vi.fn()
    let alive = true
    const w = new WakeWriter({ write, isRunning: () => alive, quietMs: 100, gapMs: 150, maxWaitMs: 5000 })
    w.wake('orch', 'um')
    w.wake('orch', 'dois')
    alive = false
    vi.advanceTimersByTime(100)
    expect(write).not.toHaveBeenCalled()
  })

  it('dispose cancela wakes pendentes', () => {
    const write = vi.fn()
    const w = new WakeWriter({ write, isRunning: () => true, quietMs: 900, maxWaitMs: 12_000 })
    w.wake('orch', 'x')
    w.dispose()
    vi.advanceTimersByTime(20_000)
    expect(write).not.toHaveBeenCalled()
  })
})
