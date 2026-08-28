import { describe, it, expect, beforeEach } from 'vitest'
import { useGrid } from '../store/gridStore'
import { useProject } from '../store/projectStore'
import { __test } from './queenBridge'
import type { Profile } from '@shared/types'
import type { QueenRequest } from '@shared/queen'

const profile = (extra: Partial<Profile> = {}): Profile => ({
  id: 'claude',
  name: 'Claude',
  command: 'claude',
  args: [],
  autoStart: false,
  source: 'global',
  ...extra,
})

function req(op: QueenRequest['op'], args: Record<string, unknown> = {}): QueenRequest {
  return { reqId: 'r1', op, args }
}

beforeEach(() => {
  useGrid.setState({ panes: [], activePaneId: null, exited: {}, status: {}, maximizedId: null })
  useProject.setState({
    currentProject: '/proj',
    recentProjects: [],
    trusted: true,
    profiles: [
      profile({ id: 'claude', role: 'orchestrator', model: 'opus', effort: 'high' }),
      profile({ id: 'reviewer', role: 'reviewer', model: 'opus', effort: 'high', command: 'claude' }),
    ],
    problems: [],
    hasMaestroFile: true,
    defaultProfile: null,
  })
})

describe('queenBridge terminals.spawn (F3 §4.12)', () => {
  it('profileId aplica harness do agente (role + flags)', async () => {
    const r = await __test.handle(req('terminals.spawn', { profileId: 'claude' })) as { id: string }
    const pane = useGrid.getState().panes.find((p) => p.id === r.id)
    expect(pane).toBeDefined()
    expect(pane!.role).toBe('orchestrator')
    expect(pane!.args).toEqual([
      '--model', 'opus',
      '--disallowedTools', 'Bash,Edit,Write,NotebookEdit',
      '--allowedTools', 'mcp__maestro__*,Read,Grep,Glob,Skill,TodoWrite,WebSearch,WebFetch',
    ])
    expect(pane!.env?.MAX_THINKING_TOKENS).toBe('16384')
    expect(pane!.env?.MAESTRO_TERMINAL_ID).toBe(r.id)
    expect(pane!.cwd).toBe('/proj')
  })

  it('model/effort da invocação vencem o default do agente', async () => {
    const r = await __test.handle(req('terminals.spawn', {
      profileId: 'reviewer',
      model: 'sonnet',
      effort: 'low',
    })) as { id: string }
    const pane = useGrid.getState().panes.find((p) => p.id === r.id)!
    expect(pane.role).toBe('reviewer') // identidade preservada
    expect(pane.args).toEqual([
      '--model', 'sonnet',
      '--disallowedTools', 'Edit,Write,NotebookEdit',
      '--allowedTools', 'mcp__maestro__*,Read,Grep,Glob,Skill,TodoWrite,WebSearch,WebFetch',
    ])
    expect(pane.env?.MAX_THINKING_TOKENS).toBe('4096')
  })

  it('parentId é repassado ao PaneConfig', async () => {
    const r = await __test.handle(req('terminals.spawn', {
      profileId: 'claude',
      parentId: 'parent-1',
    })) as { id: string }
    const pane = useGrid.getState().panes.find((p) => p.id === r.id)!
    expect(pane.parentId).toBe('parent-1')
  })

  it('command cru: pane sem role, com tid no env', async () => {
    const r = await __test.handle(req('terminals.spawn', {
      command: 'bash',
      name: 'shell',
    })) as { id: string }
    const pane = useGrid.getState().panes.find((p) => p.id === r.id)!
    expect(pane.role).toBeUndefined()
    expect(pane.command).toBe('bash')
    expect(pane.name).toBe('shell')
    expect(pane.env?.MAESTRO_TERMINAL_ID).toBe(r.id)
    expect(pane.origin).toBe('user')
  })

  it('profileId inexistente → erro', async () => {
    await expect(
      __test.handle(req('terminals.spawn', { profileId: 'ghost' })),
    ).rejects.toThrow(/profile ghost not found/)
  })

  it('sem profileId nem command → erro', async () => {
    await expect(
      __test.handle(req('terminals.spawn', {})),
    ).rejects.toThrow(/profileId or command required/)
  })

  it('mission ctx (MissionRunner, F8): cwd vence para o worktree e pane.missionId é setado', async () => {
    const r = await __test.handle(req('terminals.spawn', {
      profileId: 'claude',
      mission: { id: 'mission-1', worktreePath: '/proj/.worktrees/mission-1' },
    })) as { id: string }
    const pane = useGrid.getState().panes.find((p) => p.id === r.id)!
    expect(pane.cwd).toBe('/proj/.worktrees/mission-1')
    expect(pane.missionId).toBe('mission-1')
    expect(pane.env?.MAESTRO_MISSION_ID).toBe('mission-1')
  })
})
