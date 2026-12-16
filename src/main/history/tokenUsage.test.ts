import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { TokenUsageStore } from './tokenUsage'

let dir: string
let file: string
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'maestro-tu-')); file = join(dir, 'token-usage.jsonl') })
afterEach(() => { rmSync(dir, { recursive: true, force: true }) })

const row = (patch: Partial<Parameters<TokenUsageStore['append']>[0]> = {}) => ({
  paneId: 'p1',
  model: 'claude-sonnet-5',
  missionId: 'm1',
  agentName: 'executor-1',
  inputTokens: 100,
  outputTokens: 50,
  cacheReadTokens: 10,
  cacheWriteTokens: 5,
  costUsd: 0.01,
  ...patch,
})

describe('TokenUsageStore', () => {
  it('ignores corrupt on-disk records without losing valid UTC buckets or totals', () => {
    const date = Date.UTC(2026, 11, 6, 23, 59)
    writeFileSync(file, [
      'null',
      JSON.stringify({ ...row({ inputTokens: 900 }), createdAt: 9e15 }),
      JSON.stringify({ ...row(), inputTokens: '1000', createdAt: date }),
      JSON.stringify({ ...row(), id: 'valid', createdAt: date }),
    ].join('\n'))
    const store = new TokenUsageStore(file)
    // Only the fourth line has numeric counters and a valid ECMAScript date.
    expect(store.list().map((entry) => entry.id)).toEqual(['valid'])
    expect(store.summary().byDay).toEqual([{
      key: '2026-12-06', inputTokens: 100, outputTokens: 50, cacheReadTokens: 10,
      cacheWriteTokens: 5, costUsd: 0.01, count: 1,
    }])
  })
  it('append gera id + createdAt do now injetado', () => {
    const s = new TokenUsageStore(file, () => 999)
    const r = s.append(row())
    expect(r.id).toBeTruthy()
    expect(r.createdAt).toBe(999)
    expect(s.list()).toHaveLength(1)
  })

  it('persiste entre instâncias (mesmo arquivo)', () => {
    const s1 = new TokenUsageStore(file, () => 1)
    s1.append(row())
    const s2 = new TokenUsageStore(file, () => 2)
    expect(s2.list()).toHaveLength(1)
  })

  it('list é MRU e respeita limit', () => {
    let t = 0
    const s = new TokenUsageStore(file, () => ++t)
    for (let i = 0; i < 5; i++) s.append(row({ paneId: `p${i}` }))
    const l = s.list({ limit: 2 })
    expect(l).toHaveLength(2)
    expect(l[0].paneId).toBe('p4')
    expect(l[1].paneId).toBe('p3')
  })

  it('filtra por missionId/agentName/model/sinceMs', () => {
    let t = 0
    const s = new TokenUsageStore(file, () => ++t)
    s.append(row({ missionId: 'm1', agentName: 'a1', model: 'claude-sonnet-5' }))
    s.append(row({ missionId: 'm2', agentName: 'a2', model: 'claude-opus-4' }))
    expect(s.list({ missionId: 'm1' })).toHaveLength(1)
    expect(s.list({ agentName: 'a2' })[0].missionId).toBe('m2')
    expect(s.list({ model: 'claude-opus-4' })).toHaveLength(1)
    expect(s.list({ sinceMs: 2 })).toHaveLength(1) // só a 2ª linha (createdAt=2)
  })

  it('cap descarta os mais antigos', () => {
    let t = 0
    const s = new TokenUsageStore(file, () => ++t, 3)
    for (let i = 0; i < 6; i++) s.append(row({ paneId: `p${i}` }))
    const all = s.list({ limit: 999 })
    expect(all).toHaveLength(3)
    expect(all.map((r) => r.paneId)).toEqual(['p5', 'p4', 'p3'])
  })

  it('summary agrega por missão/agente/modelo/dia e soma totals', () => {
    let t = 0
    const day1 = Date.UTC(2026, 6, 22, 10, 0, 0)
    const s = new TokenUsageStore(file, () => day1 + (++t))
    s.append(row({ missionId: 'm1', agentName: 'a1', model: 'claude-sonnet-5', inputTokens: 100, outputTokens: 50, costUsd: 0.02 }))
    s.append(row({ missionId: 'm1', agentName: 'a2', model: 'claude-opus-4', inputTokens: 200, outputTokens: 100, costUsd: 0.05 }))
    const sum = s.summary()
    expect(sum.totals.inputTokens).toBe(300)
    expect(sum.totals.costUsd).toBeCloseTo(0.07)
    expect(sum.byMission).toHaveLength(1)
    expect(sum.byMission[0].key).toBe('m1')
    expect(sum.byAgent.map((b) => b.key).sort()).toEqual(['a1', 'a2'])
    expect(sum.byModel.map((b) => b.key).sort()).toEqual(['claude-opus-4', 'claude-sonnet-5'])
    expect(sum.byDay).toHaveLength(1) // mesmo dia UTC
  })

  it('summary trata missionId/model ausentes com bucket "(sem missão)"/"(desconhecido)"', () => {
    const s = new TokenUsageStore(file, () => 1)
    s.append(row({ missionId: null, model: undefined, agentName: undefined }))
    const sum = s.summary()
    expect(sum.byMission[0].key).toBe('(sem missão)')
    expect(sum.byModel[0].key).toBe('(desconhecido)')
    expect(sum.byAgent[0].key).toBe('(sem agente)')
  })

  it('summary ignora `limit` — agrega o conjunto filtrado inteiro', () => {
    let t = 0
    const s = new TokenUsageStore(file, () => ++t)
    for (let i = 0; i < 10; i++) s.append(row({ paneId: `p${i}`, costUsd: 0.01 }))
    const sum = s.summary({ limit: 2 })
    expect(sum.totals.count).toBe(10)
  })

  it('costUsd null não quebra a soma (tratado como 0)', () => {
    const s = new TokenUsageStore(file, () => 1)
    s.append(row({ costUsd: null }))
    const sum = s.summary()
    expect(sum.totals.costUsd).toBe(0)
  })
})
