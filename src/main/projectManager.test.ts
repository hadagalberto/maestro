import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

vi.mock('./maestroConfig', () => ({ loadMaestroConfig: vi.fn() }))
vi.mock('./maestroWatcher', () => ({ MaestroWatcher: class { start = vi.fn(); stop = vi.fn() } }))
import { loadMaestroConfig } from './maestroConfig'
import { ProjectManager } from './projectManager'
import { PROFILE_PRESETS } from '@shared/presets'
import type { LoadResult } from './maestroConfig'

function fakeConfig(over: Record<string, unknown> = {}) {
  const state = { globalProfiles: {}, currentProject: null as string | null, recentProjects: [] as string[], trust: { trustedFolders: [] as string[], deniedFolders: [] as string[] }, ...over }
  return {
    get: () => state,
    pushRecentProject: vi.fn((p: string) => { state.currentProject = p; state.recentProjects = [p] }),
  } as any
}

beforeEach(() => (loadMaestroConfig as any).mockReset())

describe('ProjectManager.computeState', () => {
  it('does not reuse a previous workspace command while switching to a new project', async ({ onTestFinished }) => {
    const root = mkdtempSync(join(tmpdir(), 'maestro-projects-'))
    onTestFinished(() => rmSync(root, { recursive: true, force: true }))
    const oldRoot = join(root, 'old'), newRoot = join(root, 'new')
    mkdirSync(oldRoot)
    mkdirSync(newRoot)
    let release!: (result: LoadResult) => void
    vi.mocked(loadMaestroConfig)
      .mockReturnValueOnce(new Promise((resolve) => { release = resolve }))
      .mockResolvedValue({ ok: true, profiles: { current: { command: 'fixture-current' } } })
    const pm = new ProjectManager(fakeConfig(), () => {})
    const previous = pm.open(oldRoot)
    await pm.open(newRoot)
    release({ ok: true, profiles: { old: { command: 'fixture-old' } } })
    expect((await previous).currentProject).toBe(newRoot)
    expect(pm.projectEntryIds()).toEqual(['current'])
    expect(pm.effectiveEntries()['old']).toBeUndefined()
  })

  it('leaves the active project and recents intact when a requested directory has disappeared', async ({ onTestFinished }) => {
    const root = mkdtempSync(join(tmpdir(), 'maestro-project-'))
    onTestFinished(() => rmSync(root, { recursive: true, force: true }))
    const file = join(root, 'regular-file.txt')
    writeFileSync(file, 'synthetic')
    const cfg = fakeConfig({ currentProject: root, recentProjects: [root] })
    const onChanged = vi.fn()
    const pm = new ProjectManager(cfg, onChanged)

    for (const path of [join(root, 'removed'), file]) {
      await expect(pm.open(path, { announce: true })).rejects.toThrow('A pasta do projeto não está acessível.')
    }
    expect(cfg.get()).toMatchObject({ currentProject: root, recentProjects: [root] })
    expect(cfg.pushRecentProject).not.toHaveBeenCalled()
    expect(loadMaestroConfig).not.toHaveBeenCalled()
    expect(onChanged).not.toHaveBeenCalled()
  })

  it('announces the selected project to the existing window when launched again', async ({ onTestFinished }) => {
    const root = mkdtempSync(join(tmpdir(), 'maestro-launch-project-'))
    onTestFinished(() => rmSync(root, { recursive: true, force: true }))
    vi.mocked(loadMaestroConfig).mockResolvedValue({ ok: 'absent' })
    const onChanged = vi.fn()
    const pm = new ProjectManager(fakeConfig(), onChanged)

    await expect(pm.open(root, { announce: true })).resolves.toMatchObject({ currentProject: root })
    expect(onChanged).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ currentProject: root, recentProjects: [root] }))
  })

  it('allows commit suggestions from a project override only with workspace trust', async () => {
    vi.mocked(loadMaestroConfig).mockResolvedValue({
      ok: true, profiles: { claude: { command: 'fixture-project', discuss: { argsTemplate: ['--print'], stdin: true } } },
    })
    const cfg = fakeConfig({ currentProject: '/fixture' })
    const pm = new ProjectManager(cfg, () => {})
    await pm.state()
    expect(pm.suggestProfile()).toBeNull()
    cfg.get().trust.trustedFolders.push('/fixture')
    expect(pm.suggestProfile()).toEqual({ command: 'fixture-project', args: ['--print'], stdin: true })
  })
  it('sem projeto -> só presets, sem problems', async () => {
    const pm = new ProjectManager(fakeConfig(), () => {})
    const st = await pm.state()
    expect(st.currentProject).toBeNull()
    expect(st.profiles.some((p) => p.id === 'claude')).toBe(true)
    expect(st.problems).toEqual([])
  })
  it('projeto com maestro.yml válido + trusted', async () => {
    ;(loadMaestroConfig as any).mockResolvedValue({ ok: true, profiles: { api: { command: 'npm', args: ['run','dev'], autoStart: true } } })
    const cfg = fakeConfig({ currentProject: '/proj', trust: { trustedFolders: ['/proj'], deniedFolders: [] } })
    const pm = new ProjectManager(cfg, () => {})
    const st = await pm.state()
    expect(st.trusted).toBe(true)
    expect(st.profiles.find((p) => p.id === 'api')!.source).toBe('project')
    expect(st.hasMaestroFile).toBe(true)
  })
  it('maestro.yml inválido -> problems preenchido', async () => {
    ;(loadMaestroConfig as any).mockResolvedValue({ ok: false, problems: [{ kind: 'schema', path: 'profiles.x', message: 'bad' }] })
    const pm = new ProjectManager(fakeConfig({ currentProject: '/p' }), () => {})
    const st = await pm.state()
    expect(st.problems.length).toBe(1)
    expect(st.defaultProfile).toBeNull()
  })
  it('defaultProfile válido é exposto no state', async () => {
    ;(loadMaestroConfig as any).mockResolvedValue({ ok: true, profiles: { api: { command: 'npm' } }, defaultProfile: 'api' })
    const pm = new ProjectManager(fakeConfig({ currentProject: '/p' }), () => {})
    expect((await pm.state()).defaultProfile).toBe('api')
  })
  it('defaultProfile pode apontar para um preset (ex.: claude)', async () => {
    ;(loadMaestroConfig as any).mockResolvedValue({ ok: true, profiles: {}, defaultProfile: 'claude' })
    const pm = new ProjectManager(fakeConfig({ currentProject: '/p' }), () => {})
    expect((await pm.state()).defaultProfile).toBe('claude')
  })
  it('defaultProfile inexistente -> null (evita botão morto)', async () => {
    ;(loadMaestroConfig as any).mockResolvedValue({ ok: true, profiles: { api: { command: 'npm' } }, defaultProfile: 'nope' })
    const pm = new ProjectManager(fakeConfig({ currentProject: '/p' }), () => {})
    expect((await pm.state()).defaultProfile).toBeNull()
  })
  it('defaultProfile desabilitado -> null (não passa no merge)', async () => {
    ;(loadMaestroConfig as any).mockResolvedValue({ ok: true, profiles: { api: { command: 'npm', disabled: true } }, defaultProfile: 'api' })
    const pm = new ProjectManager(fakeConfig({ currentProject: '/p' }), () => {})
    expect((await pm.state()).defaultProfile).toBeNull()
  })
  it('sem projeto -> defaultProfile null', async () => {
    const pm = new ProjectManager(fakeConfig(), () => {})
    expect((await pm.state()).defaultProfile).toBeNull()
  })
})
