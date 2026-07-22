import { describe, it, expect } from 'vitest'
import {
  configSet,
  missionArchiveArgs,
  missionAttachArgs,
  missionCreateArgs,
  missionStatusArgs,
  schemaByChannel,
  tasksListArgs,
} from './schemas'

describe('missionCreateArgs', () => {
  const base = { name: 'Fix login', mode: 'free' as const, intake: 'brief', useWorktree: false }

  it('aceita payload válido', () => {
    expect(missionCreateArgs.safeParse(base).success).toBe(true)
    expect(missionCreateArgs.safeParse({ ...base, mode: 'squad', useWorktree: true }).success).toBe(true)
  })

  it('rejeita name vazio e mode inválido', () => {
    expect(missionCreateArgs.safeParse({ ...base, name: '' }).success).toBe(false)
    expect(missionCreateArgs.safeParse({ ...base, mode: 'agentic' }).success).toBe(false)
  })

  it('exige useWorktree boolean', () => {
    expect(missionCreateArgs.safeParse({ name: 'x', mode: 'free', intake: '' }).success).toBe(false)
  })
})

describe('missionStatusArgs', () => {
  it('aceita todos os status canônicos', () => {
    for (const status of ['draft', 'running', 'gate', 'done', 'archived'] as const) {
      expect(missionStatusArgs.safeParse({ id: 'm1', status }).success).toBe(true)
    }
  })

  it('rejeita id vazio e status desconhecido', () => {
    expect(missionStatusArgs.safeParse({ id: '', status: 'draft' }).success).toBe(false)
    expect(missionStatusArgs.safeParse({ id: 'm1', status: 'pending' }).success).toBe(false)
  })
})

describe('missionArchiveArgs', () => {
  it('force é opcional', () => {
    expect(missionArchiveArgs.safeParse({ id: 'm1' }).success).toBe(true)
    expect(missionArchiveArgs.safeParse({ id: 'm1', force: true }).success).toBe(true)
  })
})

describe('missionAttachArgs', () => {
  it('exige missionId e paneId', () => {
    expect(missionAttachArgs.safeParse({ missionId: 'm1', paneId: 'p1' }).success).toBe(true)
    expect(missionAttachArgs.safeParse({ missionId: 'm1' }).success).toBe(false)
    expect(missionAttachArgs.safeParse({ paneId: 'p1' }).success).toBe(false)
  })
})

describe('tasksListArgs', () => {
  it('aceita vazio ou missionId', () => {
    expect(tasksListArgs.safeParse({}).success).toBe(true)
    expect(tasksListArgs.safeParse({ missionId: 'm1' }).success).toBe(true)
  })
})

describe('paneConfigSchema via configSet (missionId)', () => {
  const pane = {
    id: 'p1',
    name: 'claude',
    command: 'claude',
    cwd: '/repo',
  }

  it('aceita pane com missionId opcional', () => {
    const withMission = configSet.safeParse({ patch: { panes: [{ ...pane, missionId: 'm1' }] } })
    expect(withMission.success).toBe(true)
    if (withMission.success) expect(withMission.data.patch.panes?.[0]?.missionId).toBe('m1')

    const without = configSet.safeParse({ patch: { panes: [pane] } })
    expect(without.success).toBe(true)
    if (without.success) expect(without.data.patch.panes?.[0]?.missionId).toBeUndefined()
  })

  it('aceita missionId + role juntos (F2+F3)', () => {
    const r = configSet.safeParse({
      patch: { panes: [{ ...pane, missionId: 'm1', role: 'executor' }] },
    })
    expect(r.success).toBe(true)
    if (r.success) {
      expect(r.data.patch.panes?.[0]?.missionId).toBe('m1')
      expect(r.data.patch.panes?.[0]?.role).toBe('executor')
    }
  })
})

describe('schemaByChannel mission/*', () => {
  it('mapeia canais com args para os schemas novos', () => {
    expect(schemaByChannel['mission:create']).toBe(missionCreateArgs)
    expect(schemaByChannel['mission:setStatus']).toBe(missionStatusArgs)
    expect(schemaByChannel['mission:archive']).toBe(missionArchiveArgs)
    expect(schemaByChannel['mission:attachPane']).toBe(missionAttachArgs)
    expect(schemaByChannel['tasks:list']).toBe(tasksListArgs)
  })

  it('não registra mission:list (args undefined — raw no router)', () => {
    expect('mission:list' in schemaByChannel).toBe(false)
  })
})
