import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { SquadRuntime, type Invocation } from './squadRuntime'

const inv = (workerId: string): Invocation => ({
  workerId, orchestratorId: 'orch', missionId: 'm1', agentName: 'a', invokedAt: 0,
})

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

describe('SquadRuntime', () => {
  it('registerInvocation + invocationOf', () => {
    const s = new SquadRuntime({ kill: vi.fn(async () => {}) })
    s.registerInvocation(inv('w1'))
    expect(s.invocationOf('w1')).toMatchObject({ orchestratorId: 'orch', agentName: 'a' })
    expect(s.invocationOf('nope')).toBeNull()
  })

  it('scheduleClose dispara kill após closeDelayMs (default 30s)', async () => {
    const kill = vi.fn(async () => {})
    const s = new SquadRuntime({ kill })
    s.scheduleClose('w1')
    expect(kill).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(30_000)
    expect(kill).toHaveBeenCalledWith('w1')
  })

  it('closeDelayMs configurável', async () => {
    const kill = vi.fn(async () => {})
    const s = new SquadRuntime({ kill, closeDelayMs: 5_000 })
    expect(s.closeDelayMs).toBe(5_000)
    s.scheduleClose('w1')
    await vi.advanceTimersByTimeAsync(4_999)
    expect(kill).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(kill).toHaveBeenCalledOnce()
  })

  it('scheduleClose é idempotente (timer duplicado não dispara 2x)', async () => {
    const kill = vi.fn(async () => {})
    const s = new SquadRuntime({ kill })
    s.scheduleClose('w1')
    s.scheduleClose('w1')
    await vi.advanceTimersByTimeAsync(30_000)
    expect(kill).toHaveBeenCalledTimes(1)
  })

  it('cancelClose evita o kill', async () => {
    const kill = vi.fn(async () => {})
    const s = new SquadRuntime({ kill })
    s.scheduleClose('w1')
    s.cancelClose('w1')
    await vi.advanceTimersByTimeAsync(30_000)
    expect(kill).not.toHaveBeenCalled()
  })

  it('onWorkerClosed dispara com a invocação ao fechar (hook F7)', async () => {
    const kill = vi.fn(async () => {})
    const s = new SquadRuntime({ kill })
    const closed = vi.fn()
    s.onWorkerClosed = closed
    s.registerInvocation(inv('w1'))
    s.scheduleClose('w1')
    await vi.advanceTimersByTimeAsync(30_000)
    expect(closed).toHaveBeenCalledWith(expect.objectContaining({ workerId: 'w1' }))
  })

  it('dispose limpa todos os timers', async () => {
    const kill = vi.fn(async () => {})
    const s = new SquadRuntime({ kill })
    s.scheduleClose('w1'); s.scheduleClose('w2')
    s.dispose()
    await vi.advanceTimersByTimeAsync(30_000)
    expect(kill).not.toHaveBeenCalled()
  })
})
