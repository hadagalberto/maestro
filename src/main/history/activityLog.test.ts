import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ActivityLog } from './activityLog'

let dir: string
let file: string
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'maestro-al-')); file = join(dir, 'activity-log.jsonl') })
afterEach(() => { rmSync(dir, { recursive: true, force: true }) })

describe('ActivityLog', () => {
  it('skips null and non-record JSON when filtering a restored log', () => {
    writeFileSync(file, 'null\n"junk"\n{"id":"one","ts":1,"category":"pane","level":"info","message":"fixture"}\n')
    expect(new ActivityLog(file).list({ category: 'pane' })).toEqual([
      { id: 'one', ts: 1, category: 'pane', level: 'info', message: 'fixture' },
    ])
  })
  it('append gera id + ts do now injetado', () => {
    const log = new ActivityLog(file, () => 42)
    const r = log.append({ category: 'pane', level: 'info', message: 'pane encerrado' })
    expect(r.id).toBeTruthy()
    expect(r.ts).toBe(42)
  })

  it('persiste entre instâncias', () => {
    const l1 = new ActivityLog(file, () => 1)
    l1.append({ category: 'mission', level: 'info', message: 'missão criada' })
    const l2 = new ActivityLog(file, () => 2)
    expect(l2.list()).toHaveLength(1)
  })

  it('list é MRU e respeita limit default 200', () => {
    let t = 0
    const log = new ActivityLog(file, () => ++t)
    for (let i = 0; i < 5; i++) log.append({ category: 'system', level: 'info', message: `e${i}` })
    const l = log.list()
    expect(l).toHaveLength(5)
    expect(l[0].message).toBe('e4')
  })

  it('filtra por category/level/missionId', () => {
    const log = new ActivityLog(file, () => 1)
    log.append({ category: 'agent', level: 'info', missionId: 'm1', message: 'invocou' })
    log.append({ category: 'handoff', level: 'warn', missionId: 'm2', message: 'entrega parcial' })
    log.append({ category: 'pane', level: 'error', missionId: 'm1', message: 'crash' })
    expect(log.list({ category: 'agent' })).toHaveLength(1)
    expect(log.list({ level: 'error' })[0].message).toBe('crash')
    expect(log.list({ missionId: 'm1' })).toHaveLength(2)
  })

  it('cap descarta os mais antigos', () => {
    let t = 0
    const log = new ActivityLog(file, () => ++t, 3)
    for (let i = 0; i < 6; i++) log.append({ category: 'system', level: 'info', message: `e${i}` })
    const all = log.list({ limit: 999 })
    expect(all).toHaveLength(3)
    expect(all.map((r) => r.message)).toEqual(['e5', 'e4', 'e3'])
  })

  it('metadata opcional é preservado', () => {
    const log = new ActivityLog(file, () => 1)
    log.append({ category: 'pane', level: 'warn', message: 'exit', metadata: { code: 1 } })
    expect(log.list()[0].metadata).toEqual({ code: 1 })
  })
})
