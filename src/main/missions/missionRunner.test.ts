import { describe, it, expect, vi } from 'vitest'
import { MissionRunner, type MissionRunnerDeps } from './missionRunner'
import type { MissionMode } from '@shared/missions'
import type { MissionStartInput } from '@shared/recipes'
import type { ProfileEntry } from '@shared/types'

function fakeDeps(over: Partial<MissionRunnerDeps> = {}): MissionRunnerDeps {
  const create = vi.fn((_root: string, a: { id?: string; name: string; mode: MissionMode; intake: string }) => ({
    id: 'mission-1',
    name: a.name,
    mode: a.mode,
    status: 'draft' as const,
    intake: a.intake,
    paneIds: [],
    createdAt: 0,
  }))
  return {
    missions: { create, attachPane: vi.fn() },
    worktrees: { add: vi.fn().mockResolvedValue({ ok: true, path: '/proj/.worktrees/mission-1' }) },
    currentProject: () => '/proj',
    effectiveEntries: () => ({
      claude: { command: 'claude' } as ProfileEntry,
      reviewer: { command: 'codex', role: 'reviewer' } as ProfileEntry,
    }),
    bridge: { request: vi.fn().mockResolvedValue({ id: 'pane-1' }) },
    briefing: { inject: vi.fn() },
    defaultProfile: vi.fn().mockResolvedValue(null),
    ...over,
  }
}

describe('MissionRunner', () => {
  it('free sem defaultProfile → Error antes de missions.create', async () => {
    const deps = fakeDeps({ defaultProfile: vi.fn().mockResolvedValue(null) })
    const runner = new MissionRunner(deps)
    const input: MissionStartInput = { name: 'M', mode: 'free', intake: 'faça x' }
    await expect(runner.start(input)).rejects.toThrow(/defaultProfile/)
    expect(deps.missions.create).not.toHaveBeenCalled()
    expect(deps.worktrees.add).not.toHaveBeenCalled()
  })

  it('free com defaultProfile → spawn + attachPane + briefing.inject com o intake', async () => {
    const deps = fakeDeps({ defaultProfile: vi.fn().mockResolvedValue('claude') })
    const runner = new MissionRunner(deps)
    const input: MissionStartInput = { name: 'M', mode: 'free', intake: 'faça x' }
    const res = await runner.start(input)
    expect(res.id).toBe('mission-1')
    expect(deps.bridge.request).toHaveBeenCalledWith('terminals.spawn', {
      profileId: 'claude',
      mission: { id: 'mission-1', worktreePath: undefined },
    })
    expect(deps.missions.attachPane).toHaveBeenCalledWith('/proj', 'mission-1', 'pane-1')
    expect(deps.briefing.inject).toHaveBeenCalledWith(
      'pane-1',
      expect.stringContaining('Intake:\nfaça x'),
      expect.objectContaining({ cwd: '/proj' }),
    )
  })

  it('squad com roster não-resolvido → Error', async () => {
    const deps = fakeDeps()
    const runner = new MissionRunner(deps)
    const input: MissionStartInput = {
      name: 'M',
      mode: 'squad',
      intake: 'faça x',
      roster: [{ role: 'orchestrator', profileHint: 'ghost-cli' }],
    }
    await expect(runner.start(input)).rejects.toThrow(/não resolveu perfil/)
    expect(deps.missions.create).not.toHaveBeenCalled()
  })

  it('gates da receita chegam via briefing (squad), não dobrados no intake persistido', async () => {
    const deps = fakeDeps()
    const runner = new MissionRunner(deps)
    const input: MissionStartInput = {
      name: 'M',
      mode: 'squad',
      intake: 'faça x',
      roster: [{ role: 'orchestrator', profileHint: 'claude' }],
      gates: [{ id: 'g1', label: 'Aprovar X' }],
    }
    await runner.start(input)
    const [, briefingText] = (deps.briefing.inject as ReturnType<typeof vi.fn>).mock.calls[0]
    expect(briefingText).toContain('Gates de aprovação da receita:\n- Aprovar X')
    const createArgs = (deps.missions.create as ReturnType<typeof vi.fn>).mock.calls[0][1]
    expect(createArgs.intake).toBe('faça x')
    expect(createArgs.intake).not.toMatch(/Gates de aprovação/)
  })

  it('worktree da missão é repassado ao spawn via mission ctx (squad)', async () => {
    const deps = fakeDeps()
    const runner = new MissionRunner(deps)
    const input: MissionStartInput = {
      name: 'M',
      mode: 'squad',
      intake: 'faça x',
      roster: [{ role: 'orchestrator', profileHint: 'claude' }],
      useWorktree: true,
    }
    await runner.start(input)
    expect(deps.worktrees.add).toHaveBeenCalledOnce()
    expect(deps.bridge.request).toHaveBeenCalledWith('terminals.spawn', expect.objectContaining({
      mission: { id: 'mission-1', worktreePath: '/proj/.worktrees/mission-1' },
    }))
  })

  it('worktree da missão é repassado ao spawn via mission ctx (free)', async () => {
    const deps = fakeDeps({ defaultProfile: vi.fn().mockResolvedValue('claude') })
    const runner = new MissionRunner(deps)
    const input: MissionStartInput = { name: 'M', mode: 'free', intake: 'faça x', useWorktree: true }
    await runner.start(input)
    expect(deps.bridge.request).toHaveBeenCalledWith('terminals.spawn', {
      profileId: 'claude',
      mission: { id: 'mission-1', worktreePath: '/proj/.worktrees/mission-1' },
    })
  })

  it('gates da receita chegam via briefing injetado (free)', async () => {
    const deps = fakeDeps({ defaultProfile: vi.fn().mockResolvedValue('claude') })
    const runner = new MissionRunner(deps)
    const input: MissionStartInput = {
      name: 'M',
      mode: 'free',
      intake: 'faça x',
      gates: [{ id: 'g1', label: 'Aprovar X' }],
    }
    await runner.start(input)
    const [, briefingText] = (deps.briefing.inject as ReturnType<typeof vi.fn>).mock.calls[0]
    expect(briefingText).toContain('Gates de aprovação da receita:\n- Aprovar X')
  })
})
