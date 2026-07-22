import { describe, it, expect, vi } from 'vitest'
import { MissionRunner, type MissionRunnerDeps } from './missionRunner'
import type { MissionStartInput } from '@shared/recipes'
import type { ProfileEntry } from '@shared/types'

function fakeDeps(over: Partial<MissionRunnerDeps> = {}): MissionRunnerDeps {
  const create = vi.fn((_root: string, a: { id?: string; name: string }) => ({
    id: 'mission-1',
    name: a.name,
    mode: 'free' as const,
    status: 'draft' as const,
    intake: 'faça x',
    paneIds: [],
    createdAt: 0,
  }))
  return {
    missions: { create, attachPane: vi.fn() },
    worktrees: { add: vi.fn().mockResolvedValue({ ok: true, path: '/proj/.worktrees/mission-1' }) },
    currentProject: () => '/proj',
    effectiveEntries: () => ({ claude: { command: 'claude' } as ProfileEntry }),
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
    expect(deps.bridge.request).toHaveBeenCalledWith('terminals.spawn', { profileId: 'claude' })
    expect(deps.missions.attachPane).toHaveBeenCalledWith('/proj', 'mission-1', 'pane-1')
    expect(deps.briefing.inject).toHaveBeenCalledWith(
      'pane-1',
      expect.stringContaining('Intake:\nfaça x'),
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
})
