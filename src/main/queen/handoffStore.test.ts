import { describe, it, expect, vi, beforeEach } from 'vitest'

const { data } = vi.hoisted(() => {
  const data: Record<string, unknown> = {}
  return { data }
})
vi.mock('electron-store', () => ({
  default: vi.fn(function (this: { get: (k: string) => unknown; set: (k: string, v: unknown) => void }) {
    this.get = (k: string) => data[k]
    this.set = (k: string, v: unknown) => { data[k] = v }
  }),
}))

import { HandoffStore } from './handoffStore'

beforeEach(() => { for (const k of Object.keys(data)) delete data[k] })

const base = {
  missionId: 'm1',
  projectRoot: '/proj',
  from: { terminalId: 'w', agentName: 'reviewer-1' },
  to: 'orch',
  status: 'done' as const,
  summary: 'entrega',
  artifacts: [{ description: 'x' }],
}

describe('HandoffStore', () => {
  it('add gera id + createdAt/acceptedAt do now injetado', () => {
    const s = new HandoffStore(() => 12345)
    const h = s.add(base)
    expect(h.id).toBeTruthy()
    expect(h.createdAt).toBe(12345)
    expect(h.acceptedAt).toBe(12345)
    expect(s.get(h.id)).toMatchObject({ summary: 'entrega' })
  })

  it('persiste no store (sobrevive a nova instância com o mesmo backend)', () => {
    const s1 = new HandoffStore(() => 1)
    s1.add(base)
    const s2 = new HandoffStore(() => 2)
    expect(s2.list()).toHaveLength(1)
  })

  it('list é MRU (mais recentes primeiro) com limit default 20', () => {
    let t = 0
    const s = new HandoffStore(() => ++t)
    for (let i = 0; i < 25; i++) s.add({ ...base, summary: `h${i}` })
    const l = s.list()
    expect(l).toHaveLength(20)
    expect(l[0].summary).toBe('h24')
    expect(l[19].summary).toBe('h5')
  })

  it('filtra por missionId / projectRoot / to', () => {
    const s = new HandoffStore(() => 1)
    s.add({ ...base, missionId: 'm1', to: 'orchA', projectRoot: '/a' })
    s.add({ ...base, missionId: 'm2', to: 'orchB', projectRoot: '/b' })
    expect(s.list({ missionId: 'm1' })).toHaveLength(1)
    expect(s.list({ to: 'orchB' })[0].missionId).toBe('m2')
    expect(s.list({ projectRoot: '/a' })).toHaveLength(1)
    expect(s.list({ projectRoot: '/nope' })).toHaveLength(0)
  })

  it('cap 300 MRU descarta os mais antigos', () => {
    let t = 0
    const s = new HandoffStore(() => ++t)
    for (let i = 0; i < 305; i++) s.add({ ...base, summary: `h${i}` })
    const all = s.list({ limit: 50 })
    expect(all[0].summary).toBe('h304')
    // o mais antigo (h0..h4) foi descartado
    expect(s.list({ limit: 999 }).some((h) => h.summary === 'h0')).toBe(false)
  })
})
