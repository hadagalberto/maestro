import { describe, it, expect } from 'vitest'
import type { Profile } from '@shared/types'
import { paneFromProfile, resolveActiveMission } from './paneFromProfile'

const profile = (extra: Partial<Profile> = {}): Profile => ({
  id: 'prof-1',
  name: 'Claude',
  command: 'claude',
  args: ['--model', 'opus'],
  autoStart: false,
  source: 'global',
  ...extra,
})

describe('paneFromProfile', () => {
  it('sem missão: cwd = p.cwd ?? projectRoot ?? "." e sem missionId/MAESTRO_MISSION_ID', () => {
    const pane = paneFromProfile(profile({ cwd: '/perfil' }), {
      id: 'pane-1',
      projectRoot: '/proj',
      baseEnv: { MAESTRO_MCP_URL: 'http://q' },
    })
    expect(pane.id).toBe('pane-1')
    expect(pane.cwd).toBe('/perfil')
    expect(pane.projectRoot).toBe('/proj')
    expect(pane.missionId).toBeUndefined()
    expect(pane.env?.MAESTRO_MISSION_ID).toBeUndefined()
    expect(pane.env?.MAESTRO_TERMINAL_ID).toBe('pane-1')
    expect(pane.env?.MAESTRO_MCP_URL).toBe('http://q')
  })

  it('sem missão e sem p.cwd: cai no projectRoot', () => {
    const pane = paneFromProfile(profile(), {
      id: 'pane-2',
      projectRoot: '/proj',
      baseEnv: {},
    })
    expect(pane.cwd).toBe('/proj')
  })

  it('sem missão, sem p.cwd, sem root: cwd = "."', () => {
    const pane = paneFromProfile(profile(), {
      id: 'pane-3',
      projectRoot: null,
      baseEnv: {},
    })
    expect(pane.cwd).toBe('.')
    expect(pane.projectRoot).toBeUndefined()
  })

  it('com missão + worktree: worktree vence p.cwd; injeta missionId e MAESTRO_MISSION_ID', () => {
    const pane = paneFromProfile(profile({ cwd: '/perfil' }), {
      id: 'pane-4',
      projectRoot: '/proj',
      mission: { id: 'm-1', worktreePath: '/proj-worktrees/fix-auth-aabbccdd' },
      baseEnv: {},
    })
    expect(pane.cwd).toBe('/proj-worktrees/fix-auth-aabbccdd')
    // trust gate continua no root real
    expect(pane.projectRoot).toBe('/proj')
    expect(pane.missionId).toBe('m-1')
    expect(pane.env?.MAESTRO_MISSION_ID).toBe('m-1')
    expect(pane.env?.MAESTRO_TERMINAL_ID).toBe('pane-4')
  })

  it('com missão sem worktree: cwd = p.cwd ?? root; ainda anexa missionId', () => {
    const pane = paneFromProfile(profile({ cwd: '/perfil' }), {
      id: 'pane-5',
      projectRoot: '/proj',
      mission: { id: 'm-2' },
      baseEnv: {},
    })
    expect(pane.cwd).toBe('/perfil')
    expect(pane.missionId).toBe('m-2')
    expect(pane.env?.MAESTRO_MISSION_ID).toBe('m-2')
  })

  it('com missão sem worktree e sem p.cwd: cwd = projectRoot', () => {
    const pane = paneFromProfile(profile(), {
      id: 'pane-6',
      projectRoot: '/proj',
      mission: { id: 'm-3' },
      baseEnv: {},
    })
    expect(pane.cwd).toBe('/proj')
    expect(pane.missionId).toBe('m-3')
  })

  it('propaga parentId, yolo args e origin project', () => {
    const pane = paneFromProfile(
      profile({ source: 'project', yolo: true, autoRestart: true, color: '#f00' }),
      { id: 'pane-7', projectRoot: '/proj', parentId: 'parent-x', baseEnv: {} },
    )
    expect(pane.parentId).toBe('parent-x')
    expect(pane.origin).toBe('project')
    expect(pane.autoRestart).toBe(true)
    expect(pane.color).toBe('#f00')
    expect(pane.args).toContain('--dangerously-skip-permissions')
  })
})

describe('resolveActiveMission', () => {
  const missions = [
    { id: 'm-a', worktreePath: '/wt-a' },
    { id: 'm-b' },
  ]

  it('null se activeMissionId é null', () => {
    expect(resolveActiveMission(null, missions)).toBeNull()
  })

  it('null se id não está na lista', () => {
    expect(resolveActiveMission('m-ghost', missions)).toBeNull()
  })

  it('devolve a missão ativa', () => {
    expect(resolveActiveMission('m-a', missions)).toEqual({ id: 'm-a', worktreePath: '/wt-a' })
    expect(resolveActiveMission('m-b', missions)).toEqual({ id: 'm-b' })
  })
})
