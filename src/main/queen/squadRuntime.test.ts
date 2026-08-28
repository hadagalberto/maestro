import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { SquadRuntime } from './squadRuntime'

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

const inv = {
  workerId: 'w1', orchestratorId: 'orch', missionId: 'm1', agentName: 'a', invokedAt: 0,
}

describe('SquadRuntime', () => {
  it('invocationOf devolve o registro', () => {
    const s = new SquadRuntime({ kill: vi.fn(async () => {}) })
    s.registerInvocation(inv)
    expect(s.invocationOf('w1')).toMatchObject({ orchestratorId: 'orch', agentName: 'a' })
  })

  it('scheduleClose dispara kill após closeDelayMs', async () => {
    const kill = vi.fn(async () => {})
    const s = new SquadRuntime({ kill, closeDelayMs: 1000 })
    s.registerInvocation(inv)
    s.markHandoffDone('w1')
    s.scheduleClose('w1')
    vi.advanceTimersByTime(999)
    expect(kill).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(kill).toHaveBeenCalledWith('w1')
  })

  it('scheduleClose é idempotente', () => {
    const kill = vi.fn(async () => {})
    const s = new SquadRuntime({ kill, closeDelayMs: 1000 })
    s.scheduleClose('w1')
    s.scheduleClose('w1')
    vi.advanceTimersByTime(1000)
    expect(kill).toHaveBeenCalledTimes(1)
  })

  it('cancelClose impede o kill', () => {
    const kill = vi.fn(async () => {})
    const s = new SquadRuntime({ kill, closeDelayMs: 1000 })
    s.scheduleClose('w1')
    s.cancelClose('w1')
    vi.advanceTimersByTime(2000)
    expect(kill).not.toHaveBeenCalled()
  })

  it('idle sem output → onStall no-output', () => {
    const onStall = vi.fn()
    const s = new SquadRuntime({ kill: vi.fn(async () => {}), idleMs: 1000, onStall })
    s.registerInvocation(inv)
    vi.advanceTimersByTime(999)
    expect(onStall).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(onStall).toHaveBeenCalledWith(expect.objectContaining({ workerId: 'w1' }), 'no-output')
  })

  it('noteOutput cancela idle no-output', () => {
    const onStall = vi.fn()
    const s = new SquadRuntime({ kill: vi.fn(async () => {}), idleMs: 1000, watchdogMs: 60_000, onStall })
    s.registerInvocation(inv)
    vi.advanceTimersByTime(500)
    s.noteOutput('w1')
    vi.advanceTimersByTime(2000)
    expect(onStall).not.toHaveBeenCalled()
  })

  it('notifyExit sem handoff → onStall exit-without-handoff', () => {
    const onStall = vi.fn()
    const s = new SquadRuntime({ kill: vi.fn(async () => {}), idleMs: 60_000, onStall })
    s.registerInvocation(inv)
    s.notifyExit('w1')
    expect(onStall).toHaveBeenCalledWith(expect.objectContaining({ workerId: 'w1' }), 'exit-without-handoff')
  })

  it('markHandoffDone + notifyExit → sem stall', () => {
    const onStall = vi.fn()
    const s = new SquadRuntime({ kill: vi.fn(async () => {}), idleMs: 60_000, onStall })
    s.registerInvocation(inv)
    s.markHandoffDone('w1')
    s.notifyExit('w1')
    expect(onStall).not.toHaveBeenCalled()
  })

  it('watchdog sem handoff → onStall no-handoff-timeout', () => {
    const onStall = vi.fn()
    const s = new SquadRuntime({
      kill: vi.fn(async () => {}), idleMs: 60_000, watchdogMs: 5000, onStall,
    })
    s.registerInvocation(inv)
    s.noteOutput('w1') // cancela idle cedo
    vi.advanceTimersByTime(5000)
    expect(onStall).toHaveBeenCalledWith(expect.objectContaining({ workerId: 'w1' }), 'no-handoff-timeout')
  })

  it('dispose limpa timers', () => {
    const kill = vi.fn(async () => {})
    const s = new SquadRuntime({ kill, closeDelayMs: 1000 })
    s.scheduleClose('w1')
    s.dispose()
    vi.advanceTimersByTime(2000)
    expect(kill).not.toHaveBeenCalled()
  })
})
