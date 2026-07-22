import { describe, it, expect, vi, beforeEach } from 'vitest'

const { mockStore, data } = vi.hoisted(() => {
  const data: Record<string, unknown> = {}
  const mockStore = { get: (k: string) => data[k], set: vi.fn((k: string, v: unknown) => { data[k] = v }) }
  return { mockStore, data }
})
vi.mock('electron-store', () => ({ default: vi.fn(function () { return mockStore }) }))

import { CronStore, CRON_CAP } from './cronStore'
import type { CronJob } from '@shared/recipes'

beforeEach(() => { for (const k of Object.keys(data)) delete data[k]; mockStore.set.mockClear() })

function job(over: Partial<Omit<CronJob, 'id' | 'createdAt'>> = {}): Omit<CronJob, 'id' | 'createdAt'> {
  return {
    name: 'job', schedule: '0 7 * * *', projectRoot: '/proj', enabled: true,
    action: { kind: 'recipe', recipeId: 'builtin-autopilot' },
    ...over,
  }
}

describe('CronStore', () => {
  it('create + list + get', () => {
    const s = new CronStore()
    const j = s.create(job())
    expect(j.id).toBeTruthy()
    expect(j.createdAt).toBeGreaterThan(0)
    expect(s.list()).toHaveLength(1)
    expect(s.get(j.id)?.name).toBe('job')
    expect(s.get('nope')).toBeNull()
  })

  it('cap de 20 agendamentos lança erro explícito', () => {
    const s = new CronStore()
    for (let i = 0; i < CRON_CAP; i++) s.create(job({ name: `j${i}` }))
    expect(() => s.create(job({ name: 'excede' }))).toThrow(/limite de 20 agendamentos/)
  })

  it('update grava enabled/lastRun sem apagar outros campos', () => {
    const s = new CronStore()
    const j = s.create(job())
    s.update(j.id, { enabled: false })
    expect(s.get(j.id)?.enabled).toBe(false)
    expect(s.get(j.id)?.schedule).toBe('0 7 * * *')
    s.update(j.id, { lastRun: { at: 1, ok: true, missionId: 'm1' } })
    expect(s.get(j.id)?.lastRun).toEqual({ at: 1, ok: true, missionId: 'm1' })
  })

  it('delete remove; inexistente → false', () => {
    const s = new CronStore()
    const j = s.create(job())
    expect(s.delete(j.id)).toBe(true)
    expect(s.get(j.id)).toBeNull()
    expect(s.delete('ghost')).toBe(false)
  })
})
