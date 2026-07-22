import { describe, it, expect, beforeEach, vi } from 'vitest'
import type { MissionTask, MissionView } from '@shared/missions'
import { useMissions } from './missionStore'

const mission = (id: string, extra: Partial<MissionView> = {}): MissionView => ({
  id,
  name: id,
  mode: 'free',
  status: 'draft',
  intake: '',
  paneIds: [],
  createdAt: 1,
  ...extra,
})

const task = (id: string, missionId: string, extra: Partial<MissionTask> = {}): MissionTask => ({
  id,
  titulo: id,
  estado: 'todo',
  autor: 'agente',
  missionId,
  createdAt: 1,
  updatedAt: 1,
  ...extra,
})

const invoke = vi.fn()

beforeEach(() => {
  invoke.mockReset()
  // @ts-expect-error test stub for window.term
  globalThis.window = { term: { invoke } }
  useMissions.setState({ missions: [], tasks: [], activeMissionId: null })
})

describe('useMissions (renderer)', () => {
  it('setActive grava e limpa activeMissionId', () => {
    useMissions.getState().setActive('m1')
    expect(useMissions.getState().activeMissionId).toBe('m1')
    useMissions.getState().setActive(null)
    expect(useMissions.getState().activeMissionId).toBeNull()
  })

  it('refresh busca mission:list + tasks:list e preenche o estado', async () => {
    const missions = [mission('m1', { status: 'running' }), mission('m2', { worktreeMissing: true, worktreePath: '/tmp/wt' })]
    const tasks = [task('t1', 'm1', { estado: 'doing' }), task('t2', 'm1', { estado: 'done' })]
    invoke.mockImplementation(async (channel: string) => {
      if (channel === 'mission:list') return missions
      if (channel === 'tasks:list') return tasks
      throw new Error(`canal inesperado: ${channel}`)
    })

    await useMissions.getState().refresh()

    expect(invoke).toHaveBeenCalledWith('mission:list', undefined)
    expect(invoke).toHaveBeenCalledWith('tasks:list', {})
    expect(useMissions.getState().missions).toEqual(missions)
    expect(useMissions.getState().tasks).toEqual(tasks)
    // refresh não mexe na seleção ativa
    expect(useMissions.getState().activeMissionId).toBeNull()
  })

  it('refresh preserva activeMissionId', async () => {
    useMissions.setState({ activeMissionId: 'm1' })
    invoke.mockImplementation(async (channel: string) => {
      if (channel === 'mission:list') return [mission('m1')]
      if (channel === 'tasks:list') return []
      return []
    })
    await useMissions.getState().refresh()
    expect(useMissions.getState().activeMissionId).toBe('m1')
  })
})
