import { render } from 'vitest-browser-react'
import { expect, test, beforeEach, vi } from 'vitest'
import type { Mission, MissionMode } from '@shared/missions'
import { MissionWizard, missionSlug, previewWorktree, squadPreamble } from './MissionWizard'
import { useMissions } from '../store/missionStore'
import { useProject } from '../store/projectStore'
import { useGrid } from '../store/gridStore'

const SQUAD_PROFILES = [
  { id: 'maestro', name: 'Maestro', command: 'claude', args: [], autoStart: false, role: 'orchestrator' as const, source: 'project' as const },
  { id: 'coder', name: 'Coder', command: 'claude', args: [], autoStart: false, role: 'executor' as const, source: 'project' as const },
]

const emptyProject = {
  currentProject: null as string | null,
  recentProjects: [] as string[],
  trusted: true,
  profiles: [] as never[],
  problems: [] as never[],
  hasMaestroFile: false,
  defaultProfile: null as string | null,
}

function mockTerm(opts: {
  isRepo?: boolean
  create?: (args: unknown) => Promise<{ ok: true; mission: Mission } | { ok: false; message: string }>
}) {
  const invoke = vi.fn().mockImplementation(async (ch: string, args?: unknown) => {
    if (ch === 'git:status') {
      return {
        isRepo: opts.isRepo ?? false,
        branch: opts.isRepo ? 'main' : null,
        ahead: 0,
        behind: 0,
        hasRemote: false,
        staged: [],
        unstaged: [],
      }
    }
    if (ch === 'mission:create') {
      if (opts.create) return opts.create(args)
      return {
        ok: true,
        mission: {
          id: 'm-new',
          name: (args as { name: string }).name,
          mode: (args as { mode: MissionMode }).mode,
          status: 'draft',
          intake: (args as { intake: string }).intake,
          paneIds: [],
          createdAt: Date.now(),
        } satisfies Mission,
      }
    }
    if (ch === 'mission:list') return useMissions.getState().missions
    if (ch === 'tasks:list') return useMissions.getState().tasks
    return undefined
  })
  ;(window as unknown as { term: object }).term = {
    invoke,
    onMissionsChanged: () => () => {},
  }
  return invoke
}

beforeEach(() => {
  useMissions.setState({ missions: [], tasks: [], activeMissionId: null })
  useProject.setState({ ...emptyProject, currentProject: '/repos/app' })
})

test('slug: lowercase, [a-z0-9-], máx. 24', () => {
  expect(missionSlug('Fix Auth Flow!')).toBe('fix-auth-flow')
  expect(missionSlug('A'.repeat(40))).toHaveLength(24)
  expect(missionSlug('---')).toBe('mission')
})

test('previewWorktree monta branch e pasta irmã', () => {
  const p = previewWorktree('/repos/app', 'Fix Auth')
  expect(p.branch).toBe('maestro/fix-auth-xxxxxxxx')
  expect(p.path.replace(/\\/g, '/')).toBe('/repos/app-worktrees/fix-auth-xxxxxxxx')
})

test('squadPreamble lista o roster e o intake', () => {
  const s = squadPreamble([{ agent: 'Coder', profileId: 'coder', role: 'executor' }], 'faça X')
  expect(s).toMatch(/agent_invoke/)
  expect(s).toMatch(/- Coder \(executor\)/)
  expect(s).toMatch(/faça X/)
  // re-sync pós-restart + cobrança/kill de worker travado (spec §5 e apêndice)
  expect(s).toMatch(/re-sincronize o estado com handoff_list/)
  expect(s).toMatch(/kill_terminal/)
})

test('abre no passo 1 com cards Livre e Squad', async () => {
  mockTerm({ isRepo: true })
  const screen = await render(<MissionWizard onClose={() => {}} />)
  await expect.element(screen.getByTestId('wizard-step-mode')).toBeVisible()
  await expect.element(screen.getByTestId('mode-free')).toBeVisible()
  await expect.element(screen.getByTestId('mode-squad')).toBeVisible()
  await expect.element(screen.getByText(/orquestra um roster/i)).toBeVisible()
  await expect.element(screen.getByText('passo 1/3')).toBeVisible()
})

test('navega 3 passos: modo → nome/intake → worktree', async () => {
  mockTerm({ isRepo: true })
  const screen = await render(<MissionWizard onClose={() => {}} />)

  await screen.getByRole('button', { name: 'Continuar' }).click()
  await expect.element(screen.getByTestId('wizard-step-intake')).toBeVisible()
  await expect.element(screen.getByText('passo 2/3')).toBeVisible()

  // sem nome não avança
  await expect.element(screen.getByRole('button', { name: 'Continuar' })).toBeDisabled()

  await screen.getByPlaceholder('ex: fix auth').fill('fix auth')
  await expect.element(screen.getByRole('button', { name: 'Continuar' })).toBeEnabled()
  await screen.getByRole('button', { name: 'Continuar' }).click()
  await expect.element(screen.getByTestId('wizard-step-worktree')).toBeVisible()
  await expect.element(screen.getByText('passo 3/3')).toBeVisible()
  await expect.element(screen.getByText(/Isolar em git worktree/)).toBeVisible()
})

test('worktree desabilitado sem repo git + hint', async () => {
  mockTerm({ isRepo: false })
  const screen = await render(<MissionWizard onClose={() => {}} />)
  await screen.getByRole('button', { name: 'Continuar' }).click()
  await screen.getByPlaceholder('ex: fix auth').fill('sem repo')
  await screen.getByRole('button', { name: 'Continuar' }).click()

  await vi.waitFor(() => {
    const cb = document.querySelector('[data-testid="use-worktree"]') as HTMLInputElement | null
    expect(cb).toBeTruthy()
    expect(cb!.disabled).toBe(true)
  })
  await expect.element(screen.getByTestId('worktree-hint')).toBeVisible()
  await expect.element(screen.getByText(/não é um repositório git/i)).toBeVisible()
})

test('worktree desabilitado sem projeto aberto', async () => {
  useProject.setState({ ...emptyProject, currentProject: null })
  mockTerm({ isRepo: true })
  const screen = await render(<MissionWizard onClose={() => {}} />)
  await screen.getByRole('button', { name: 'Continuar' }).click()
  await screen.getByPlaceholder('ex: fix auth').fill('sem proj')
  await screen.getByRole('button', { name: 'Continuar' }).click()

  await vi.waitFor(() => {
    const cb = document.querySelector('[data-testid="use-worktree"]') as HTMLInputElement | null
    expect(cb).toBeTruthy()
    expect(cb!.disabled).toBe(true)
  })
  await expect.element(screen.getByText(/Abra um projeto/i)).toBeVisible()
})

test('erro inline em {ok:false} no passo 3, nada setActive', async () => {
  const invoke = mockTerm({
    isRepo: true,
    create: async () => ({ ok: false, message: 'git worktree add falhou: unborn HEAD' }),
  })
  const onClose = vi.fn()
  const screen = await render(<MissionWizard onClose={onClose} />)

  await screen.getByRole('button', { name: 'Continuar' }).click()
  await screen.getByPlaceholder('ex: fix auth').fill('quebrada')
  await screen.getByRole('button', { name: 'Continuar' }).click()
  await screen.getByTestId('create-mission').click()

  await expect.element(screen.getByTestId('wizard-error')).toBeVisible()
  await expect.element(screen.getByText(/unborn HEAD/)).toBeVisible()
  expect(useMissions.getState().activeMissionId).toBeNull()
  expect(onClose).not.toHaveBeenCalled()
  expect(invoke).toHaveBeenCalledWith(
    'mission:create',
    expect.objectContaining({ name: 'quebrada', mode: 'free', useWorktree: false }),
  )
  // ainda no passo 3
  await expect.element(screen.getByTestId('wizard-step-worktree')).toBeVisible()
})

test('{ok:true} seta active e fecha', async () => {
  mockTerm({
    isRepo: true,
    create: async (args) => ({
      ok: true,
      mission: {
        id: 'm-ok',
        name: (args as { name: string }).name,
        mode: 'free',
        status: 'draft',
        intake: '',
        paneIds: [],
        createdAt: 1,
      },
    }),
  })
  const onClose = vi.fn()
  const screen = await render(<MissionWizard onClose={onClose} />)

  await screen.getByRole('button', { name: 'Continuar' }).click()
  await screen.getByPlaceholder('ex: fix auth').fill('ok missao')
  await screen.getByPlaceholder('Contexto para os agentes…').fill('brief')
  await screen.getByRole('button', { name: 'Continuar' }).click()
  await screen.getByTestId('create-mission').click()

  await vi.waitFor(() => {
    expect(useMissions.getState().activeMissionId).toBe('m-ok')
    expect(onClose).toHaveBeenCalled()
  })
})

test('squad: maestro obrigatório + roster ≥1 barram o Continuar do passo 2', async () => {
  useProject.setState({ ...emptyProject, currentProject: '/repos/app', profiles: SQUAD_PROFILES as never })
  mockTerm({ isRepo: true })
  const screen = await render(<MissionWizard onClose={() => {}} />)

  await screen.getByTestId('mode-squad').click()
  await screen.getByRole('button', { name: 'Continuar' }).click()
  await expect.element(screen.getByTestId('squad-config')).toBeVisible()

  // com nome mas sem maestro/roster → Continuar desabilitado
  await screen.getByPlaceholder('ex: fix auth').fill('build feature')
  await expect.element(screen.getByRole('button', { name: 'Continuar' })).toBeDisabled()

  // escolhe maestro — ainda falta roster
  await screen.getByTestId('maestro-select').selectOptions('Maestro')
  await expect.element(screen.getByRole('button', { name: 'Continuar' })).toBeDisabled()

  // seleciona 1 agente no roster → habilita
  await screen.getByTestId('roster-chip-coder').click()
  await expect.element(screen.getByRole('button', { name: 'Continuar' })).toBeEnabled()
})

test('squad: cria com roster, spawna o maestro e injeta o briefing', async () => {
  useProject.setState({ ...emptyProject, currentProject: '/repos/app', profiles: SQUAD_PROFILES as never })
  useGrid.setState({ panes: [], activePaneId: null, exited: {}, status: {}, maximizedId: null })
  const invoke = mockTerm({
    isRepo: false,
    create: async (args) => ({
      ok: true,
      mission: {
        id: 'm-squad',
        name: (args as { name: string }).name,
        mode: 'squad',
        status: 'draft',
        intake: (args as { intake: string }).intake,
        paneIds: [],
        createdAt: 1,
      },
    }),
  })
  const onClose = vi.fn()
  const screen = await render(<MissionWizard onClose={onClose} />)

  await screen.getByTestId('mode-squad').click()
  await screen.getByRole('button', { name: 'Continuar' }).click()
  await screen.getByPlaceholder('ex: fix auth').fill('squad mission')
  await screen.getByPlaceholder('Contexto para os agentes…').fill('faça o site')
  await screen.getByTestId('maestro-select').selectOptions('Maestro')
  await screen.getByTestId('roster-chip-coder').click()
  await screen.getByRole('button', { name: 'Continuar' }).click()
  await screen.getByTestId('create-mission').click()

  await vi.waitFor(() => {
    expect(useMissions.getState().activeMissionId).toBe('m-squad')
    expect(onClose).toHaveBeenCalled()
  })
  // mission:create recebeu o roster
  expect(invoke).toHaveBeenCalledWith('mission:create', expect.objectContaining({
    mode: 'squad',
    roster: [{ agent: 'Coder', profileId: 'coder', role: 'executor' }],
  }))
  // spawnou 1 pane (o maestro, role orchestrator) e injetou o briefing
  const panes = useGrid.getState().panes
  expect(panes).toHaveLength(1)
  expect(panes[0].role).toBe('orchestrator')
  expect(invoke).toHaveBeenCalledWith('mission:injectBriefing', expect.objectContaining({ paneId: panes[0].id }))
})

test('checkbox worktree + preview com repo git', async () => {
  mockTerm({ isRepo: true })
  const screen = await render(<MissionWizard onClose={() => {}} />)
  await screen.getByRole('button', { name: 'Continuar' }).click()
  await screen.getByPlaceholder('ex: fix auth').fill('Fix Auth')
  await screen.getByRole('button', { name: 'Continuar' }).click()

  await vi.waitFor(() => {
    const cb = document.querySelector('[data-testid="use-worktree"]') as HTMLInputElement | null
    expect(cb).toBeTruthy()
    expect(cb!.disabled).toBe(false)
  })

  await screen.getByTestId('use-worktree').click()
  await expect.element(screen.getByTestId('worktree-preview')).toBeVisible()
  await expect.element(screen.getByText(/maestro\/fix-auth-xxxxxxxx/)).toBeVisible()
})
