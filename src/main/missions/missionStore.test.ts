import { describe, it, expect, vi, beforeEach } from 'vitest'

const { mockStore, data } = vi.hoisted(() => {
  const data: Record<string, unknown> = {}
  const mockStore = { get: (k: string) => data[k], set: vi.fn((k: string, v: unknown) => { data[k] = v }) }
  return { mockStore, data }
})
vi.mock('electron-store', () => ({ default: vi.fn(function () { return mockStore }) }))

import { MissionStore, MISSION_CAP, TASK_CAP } from './missionStore'

beforeEach(() => {
  for (const k of Object.keys(data)) delete data[k]
  mockStore.set.mockClear()
})

describe('MissionStore', () => {
  it('create + list + get por projeto (isolamento entre roots)', () => {
    const s = new MissionStore()
    const m = s.create('/a', { name: 'Alpha', mode: 'free', intake: 'fazer X' })
    expect(m.status).toBe('draft')
    expect(m.paneIds).toEqual([])
    expect(m.name).toBe('Alpha')
    expect(m.mode).toBe('free')
    expect(m.intake).toBe('fazer X')
    expect(m.id).toBeTruthy()
    expect(m.createdAt).toBeGreaterThan(0)

    expect(s.list('/a')).toHaveLength(1)
    expect(s.list('/b')).toHaveLength(0)
    expect(s.get('/a', m.id)).toEqual(m)
    expect(s.get('/b', m.id)).toBeNull()
    expect(s.get('/a', 'inexistente')).toBeNull()
  })

  it('create aceita id e worktreePath opcionais', () => {
    const s = new MissionStore()
    const m = s.create('/a', {
      id: 'fixed-id',
      name: 'W',
      mode: 'squad',
      intake: '',
      worktreePath: '/tmp/wt',
    })
    expect(m.id).toBe('fixed-id')
    expect(m.worktreePath).toBe('/tmp/wt')
    expect(m.mode).toBe('squad')
  })

  it('create persiste maestroProfileId (permite relançar o maestro)', () => {
    const s = new MissionStore()
    const m = s.create('/a', {
      name: 'S', mode: 'squad', intake: 'x', maestroProfileId: 'claude',
    })
    expect(s.get('/a', m.id)?.maestroProfileId).toBe('claude')
    const semMaestro = s.create('/a', { name: 'F', mode: 'free', intake: '' })
    expect(s.get('/a', semMaestro.id)?.maestroProfileId).toBeUndefined()
  })

  it('setStatus atualiza e retorna null se inexistente', () => {
    const s = new MissionStore()
    const m = s.create('/a', { name: 'A', mode: 'free', intake: '' })
    const updated = s.setStatus('/a', m.id, 'gate')
    expect(updated?.status).toBe('gate')
    expect(s.get('/a', m.id)?.status).toBe('gate')
    expect(s.setStatus('/a', 'nope', 'done')).toBeNull()
  })

  it('attachPane: draft → running no 1º pane', () => {
    const s = new MissionStore()
    const m = s.create('/a', { name: 'A', mode: 'free', intake: '' })
    expect(m.status).toBe('draft')

    s.attachPane('/a', m.id, 'pane-1')
    const after = s.get('/a', m.id)!
    expect(after.status).toBe('running')
    expect(after.paneIds).toEqual(['pane-1'])

    // segundo pane não regride status; não duplica id
    s.setStatus('/a', m.id, 'gate')
    s.attachPane('/a', m.id, 'pane-1')
    s.attachPane('/a', m.id, 'pane-2')
    const again = s.get('/a', m.id)!
    expect(again.status).toBe('gate')
    expect(again.paneIds).toEqual(['pane-1', 'pane-2'])
  })

  it('detachPane varre TODOS os roots (troca de projeto)', () => {
    const s = new MissionStore()
    const ma = s.create('/projA', { name: 'A', mode: 'free', intake: '' })
    const mb = s.create('/projB', { name: 'B', mode: 'free', intake: '' })
    s.attachPane('/projA', ma.id, 'pane-shared')
    s.attachPane('/projA', ma.id, 'pane-only-a')
    s.attachPane('/projB', mb.id, 'pane-shared')

    // "projeto corrente" é B; detach ainda remove pane do projeto A
    s.detachPane('pane-shared')

    expect(s.get('/projA', ma.id)?.paneIds).toEqual(['pane-only-a'])
    expect(s.get('/projB', mb.id)?.paneIds).toEqual([])
  })

  it('cap de missões: arquivadas antigas são descartadas; só ativas recusam', () => {
    const s = new MissionStore()
    // preenche até CAP-1 com ativas + 1 arquivada no início
    for (let i = 0; i < MISSION_CAP - 1; i++) {
      s.create('/a', { name: `m${i}`, mode: 'free', intake: '' })
    }
    const oldest = s.list('/a')[0]
    s.setStatus('/a', oldest.id, 'archived')
    // mais uma ativa → total CAP (1 archived + CAP-1 actives... wait we have CAP-1 total, 1 archived so CAP-2 active + 1 archived)
    // fill one more to reach CAP
    s.create('/a', { name: 'fill', mode: 'free', intake: '' })
    expect(s.list('/a')).toHaveLength(MISSION_CAP)

    // create with room via discarding oldest archived
    const next = s.create('/a', { name: 'nova', mode: 'free', intake: '' })
    expect(next.name).toBe('nova')
    expect(s.list('/a')).toHaveLength(MISSION_CAP)
    expect(s.get('/a', oldest.id)).toBeNull()

    // agora todas ativas no cap → recusa
    for (const m of s.list('/a')) {
      if (m.status === 'archived') s.setStatus('/a', m.id, 'draft')
    }
    // force all non-archived at CAP (already)
    expect(() => s.create('/a', { name: 'fail', mode: 'free', intake: '' })).toThrow(
      /arquive missões antigas/,
    )
  })

  it('createTask + listTasks + updateTask; null se missão ausente/archived', () => {
    const s = new MissionStore()
    const m = s.create('/a', { name: 'A', mode: 'free', intake: '' })
    const other = s.create('/a', { name: 'B', mode: 'free', intake: '' })

    expect(s.createTask('/a', { missionId: 'nope', titulo: 'x', autor: 'agente' })).toBeNull()

    const t = s.createTask('/a', { missionId: m.id, titulo: 'fazer', autor: 'claude' })
    expect(t).not.toBeNull()
    expect(t!.estado).toBe('todo')
    expect(t!.titulo).toBe('fazer')
    expect(t!.autor).toBe('claude')
    expect(t!.missionId).toBe(m.id)

    s.createTask('/a', { missionId: other.id, titulo: 'outra', autor: 'x' })
    expect(s.listTasks('/a')).toHaveLength(2)
    expect(s.listTasks('/a', m.id)).toHaveLength(1)
    expect(s.listTasks('/b')).toHaveLength(0)

    const moved = s.updateTask('/a', t!.id, { estado: 'doing', titulo: 'fazendo' })
    expect(moved?.estado).toBe('doing')
    expect(moved?.titulo).toBe('fazendo')
    expect(moved!.updatedAt).toBeGreaterThanOrEqual(t!.createdAt)

    expect(s.updateTask('/a', 'inexistente', { estado: 'done' })).toBeNull()

    s.setStatus('/a', m.id, 'archived')
    expect(s.createTask('/a', { missionId: m.id, titulo: 'depois', autor: 'x' })).toBeNull()
  })

  it('createTask/updateTask aceitam paneId opcional (StatusService — F8)', () => {
    const s = new MissionStore()
    const m = s.create('/a', { name: 'A', mode: 'squad', intake: '' })

    const semPane = s.createTask('/a', { missionId: m.id, titulo: 'genérica', autor: 'a' })
    expect(semPane!.paneId).toBeUndefined()

    const comPane = s.createTask('/a', { missionId: m.id, titulo: 'do worker', autor: 'a', paneId: 'pane-1' })
    expect(comPane!.paneId).toBe('pane-1')

    const movida = s.updateTask('/a', comPane!.id, { paneId: 'pane-2' })
    expect(movida?.paneId).toBe('pane-2')

    // updateTask sem paneId no patch preserva o valor anterior (não apaga)
    const soTitulo = s.updateTask('/a', comPane!.id, { titulo: 'renomeada' })
    expect(soTitulo?.paneId).toBe('pane-2')
  })

  it('cap de tasks descarta as mais antigas (slice)', () => {
    const s = new MissionStore()
    const m = s.create('/a', { name: 'A', mode: 'free', intake: '' })
    for (let i = 0; i < TASK_CAP + 10; i++) {
      s.createTask('/a', { missionId: m.id, titulo: `t${i}`, autor: 'a' })
    }
    const tasks = s.listTasks('/a')
    expect(tasks).toHaveLength(TASK_CAP)
    expect(tasks[0].titulo).toBe('t10')
    expect(tasks[tasks.length - 1].titulo).toBe(`t${TASK_CAP + 9}`)
  })
})
