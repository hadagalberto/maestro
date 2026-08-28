import { render } from 'vitest-browser-react'
import { expect, test, beforeEach, vi } from 'vitest'
import type { Mission, MissionMode } from '@shared/missions'
import type { Recipe } from '@shared/recipes'
import { MissionWizard, missionSlug, previewWorktree, squadPreamble, resolveRecipeRosterEntry } from './MissionWizard'
import { useMissions } from '../store/missionStore'
import { useProject } from '../store/projectStore'
import { useGrid } from '../store/gridStore'
import { useSettings } from '../store/settingsStore'
import { DEFAULT_CONFIG } from '@shared/types'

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
  recipes?: Recipe[]
}) {
  const invoke = vi.fn().mockImplementation(async (ch: string, args?: unknown) => {
    if (ch === 'recipes:list') return opts.recipes ?? []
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
  useSettings.setState({ settings: { ...DEFAULT_CONFIG.settings } })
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
  expect(s).toMatch(/- Coder \(executor\) — subagente/)
  expect(s).toMatch(/faça X/)
  // pure-orch + modelo subagente (pai orquestra, filhos executam)
  expect(s).toMatch(/SÓ ORQUESTRA/)
  expect(s).toMatch(/SUBAGENTES/)
  expect(s).toMatch(/controle volta a você/i)
  expect(s).toMatch(/list_agents/)
  // re-sync pós-restart + cobrança/kill de subagente travado (spec §5 e apêndice)
  expect(s).toMatch(/handoff_list/)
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

// F9 (Config Geral) — settings.orchestratorModel entra como default do maestro só quando
// o próprio perfil não define um model (não quebra o override por-agente).
test('squad: sem model no perfil do maestro, usa settings.orchestratorModel como default', async () => {
  useProject.setState({ ...emptyProject, currentProject: '/repos/app', profiles: SQUAD_PROFILES as never })
  useGrid.setState({ panes: [], activePaneId: null, exited: {}, status: {}, maximizedId: null })
  useSettings.setState({ settings: { ...DEFAULT_CONFIG.settings, orchestratorModel: 'claude-opus-4' } })
  mockTerm({
    isRepo: false,
    create: async (args) => ({
      ok: true,
      mission: {
        id: 'm-squad-2', name: (args as { name: string }).name, mode: 'squad', status: 'draft',
        intake: (args as { intake: string }).intake, paneIds: [], createdAt: 1,
      },
    }),
  })
  const screen = await render(<MissionWizard onClose={() => {}} />)

  await screen.getByTestId('mode-squad').click()
  await screen.getByRole('button', { name: 'Continuar' }).click()
  await screen.getByPlaceholder('ex: fix auth').fill('squad mission')
  await screen.getByTestId('maestro-select').selectOptions('Maestro')
  await screen.getByTestId('roster-chip-coder').click()
  await screen.getByRole('button', { name: 'Continuar' }).click()
  await screen.getByTestId('create-mission').click()

  await vi.waitFor(() => expect(useGrid.getState().panes).toHaveLength(1))
  expect(useGrid.getState().panes[0].args).toContain('claude-opus-4')
})

test('squad: perfil do maestro com model próprio vence settings.orchestratorModel', async () => {
  const profilesWithModel = [
    { ...SQUAD_PROFILES[0], model: 'sonnet' },
    SQUAD_PROFILES[1],
  ]
  useProject.setState({ ...emptyProject, currentProject: '/repos/app', profiles: profilesWithModel as never })
  useGrid.setState({ panes: [], activePaneId: null, exited: {}, status: {}, maximizedId: null })
  useSettings.setState({ settings: { ...DEFAULT_CONFIG.settings, orchestratorModel: 'claude-opus-4' } })
  mockTerm({
    isRepo: false,
    create: async (args) => ({
      ok: true,
      mission: {
        id: 'm-squad-3', name: (args as { name: string }).name, mode: 'squad', status: 'draft',
        intake: (args as { intake: string }).intake, paneIds: [], createdAt: 1,
      },
    }),
  })
  const screen = await render(<MissionWizard onClose={() => {}} />)

  await screen.getByTestId('mode-squad').click()
  await screen.getByRole('button', { name: 'Continuar' }).click()
  await screen.getByPlaceholder('ex: fix auth').fill('squad mission')
  await screen.getByTestId('maestro-select').selectOptions('Maestro')
  await screen.getByTestId('roster-chip-coder').click()
  await screen.getByRole('button', { name: 'Continuar' }).click()
  await screen.getByTestId('create-mission').click()

  await vi.waitFor(() => expect(useGrid.getState().panes).toHaveLength(1))
  const pane = useGrid.getState().panes[0]
  expect(pane.args).toContain('sonnet')
  expect(pane.args).not.toContain('claude-opus-4')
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

// --- F8 §4.14 — select de receita + autofill (delta) ---

const RECIPE: Recipe = {
  id: 'builtin-x', name: 'Site Factory', mode: 'squad',
  roster: [
    { role: 'orchestrator', profileHint: 'claude', name: 'maestro' },
    { role: 'executor', profileHint: 'claude', name: 'frontend' },
  ],
  intake: [
    { id: 'publico', label: 'Público-alvo' },
    { id: 'secoes', label: 'Seções', value: 'hero, features' },
  ],
  gates: [{ id: 'g1', label: 'Aprovar styleboard' }],
  builtin: true, createdAt: 1, updatedAt: 1,
}

test('resolveRecipeRosterEntry: profileId direto, depois hint por id, depois por basename do command', () => {
  const profiles = [
    { id: 'maestro', name: 'Maestro', command: '/usr/bin/claude', args: [], autoStart: false, source: 'project' as const },
    { id: 'other', name: 'Other', command: 'claude', args: [], autoStart: false, source: 'project' as const },
  ]
  expect(resolveRecipeRosterEntry({ role: 'orchestrator', profileId: 'maestro' }, profiles)?.id).toBe('maestro')
  expect(resolveRecipeRosterEntry({ role: 'orchestrator', profileHint: 'other' }, profiles)?.id).toBe('other')
  expect(resolveRecipeRosterEntry({ role: 'orchestrator', profileHint: 'claude' }, profiles)?.id).toBe('maestro')
  expect(resolveRecipeRosterEntry({ role: 'orchestrator', profileHint: 'ghost' }, profiles)).toBeNull()
})

test('escolher receita trava o modo e pré-preenche maestro/roster/intake (delta destacado)', async () => {
  useProject.setState({ ...emptyProject, currentProject: '/repos/app', profiles: SQUAD_PROFILES as never })
  mockTerm({ isRepo: false, recipes: [RECIPE] })
  const screen = await render(<MissionWizard onClose={() => {}} />)

  await expect.element(screen.getByTestId('wizard-recipe-select')).toBeVisible()
  await screen.getByTestId('wizard-recipe-select').selectOptions('Site Factory (da casa)')
  await expect.element(screen.getByTestId('mode-squad')).toBeDisabled()
  await screen.getByRole('button', { name: 'Continuar' }).click()

  await screen.getByPlaceholder('ex: fix auth').fill('via receita')
  await expect.element(screen.getByTestId('squad-config')).toBeVisible()
  // maestro resolvido via profileHint 'claude' → perfil "Maestro" (command claude)
  await expect.element(screen.getByTestId('maestro-select')).toHaveValue('maestro')
  // frontend resolvido pelo mesmo hint 'claude' → único agente executor disponível é 'coder'
  await expect.element(screen.getByTestId('roster-chip-coder')).toHaveAttribute('data-selected', 'true')

  // intake: campo com value vem preenchido; sem value fica vazio e bloqueia o avanço
  await expect.element(screen.getByTestId('recipe-intake-secoes')).toHaveValue('hero, features')
  await expect.element(screen.getByRole('button', { name: 'Continuar' })).toBeDisabled()
  await screen.getByTestId('recipe-intake-publico').fill('startups')
  await expect.element(screen.getByRole('button', { name: 'Continuar' })).toBeEnabled()
})

test('cria com receita: intake materializado + gates anexados ao briefing', async () => {
  useProject.setState({ ...emptyProject, currentProject: '/repos/app', profiles: SQUAD_PROFILES as never })
  useGrid.setState({ panes: [], activePaneId: null, exited: {}, status: {}, maximizedId: null })
  const invoke = mockTerm({
    isRepo: false,
    recipes: [RECIPE],
    create: async (args) => ({
      ok: true,
      mission: {
        id: 'm-recipe', name: (args as { name: string }).name, mode: 'squad', status: 'draft',
        intake: (args as { intake: string }).intake, paneIds: [], createdAt: 1,
      },
    }),
  })
  const onClose = vi.fn()
  const screen = await render(<MissionWizard onClose={onClose} />)

  await screen.getByTestId('wizard-recipe-select').selectOptions('Site Factory (da casa)')
  await screen.getByRole('button', { name: 'Continuar' }).click()
  await screen.getByPlaceholder('ex: fix auth').fill('via receita')
  await screen.getByTestId('recipe-intake-publico').fill('startups')
  await screen.getByRole('button', { name: 'Continuar' }).click()
  await screen.getByTestId('create-mission').click()

  await vi.waitFor(() => { expect(onClose).toHaveBeenCalled() })
  expect(invoke).toHaveBeenCalledWith('mission:create', expect.objectContaining({
    mode: 'squad', intake: 'Público-alvo: startups\nSeções: hero, features',
  }))
  const briefingCall = invoke.mock.calls.find((c) => c[0] === 'mission:injectBriefing')
  expect(briefingCall).toBeTruthy()
  expect((briefingCall![1] as { briefing: string }).briefing).toContain('Aprovar styleboard')
})

// --- F8 (Harness automático) §3.4 ponto 3 — chip explicável do intake ---

test('squadPreamble documenta taskType/complexity de agent_invoke', () => {
  const s = squadPreamble([{ agent: 'Coder', profileId: 'coder', role: 'executor' }], 'faça X')
  expect(s).toMatch(/taskType/)
  expect(s).toMatch(/complexity/)
})

test('chip aparece ao digitar intake e some com o campo vazio', async () => {
  mockTerm({ isRepo: true })
  const screen = await render(<MissionWizard onClose={() => {}} />)
  await screen.getByRole('button', { name: 'Continuar' }).click()
  await expect.element(screen.getByTestId('harness-chip-box')).not.toBeInTheDocument()

  await screen.getByPlaceholder('Contexto para os agentes…').fill('Corrigir o bug que quebra o login')
  await expect.element(screen.getByTestId('harness-chip-box')).toBeVisible()

  await screen.getByPlaceholder('Contexto para os agentes…').fill('')
  await expect.element(screen.getByTestId('harness-chip-box')).not.toBeInTheDocument()
})

test('confiança >= 0.5 pré-preenche os selects de tipo/complexidade (editável)', async () => {
  mockTerm({ isRepo: true })
  const screen = await render(<MissionWizard onClose={() => {}} />)
  await screen.getByRole('button', { name: 'Continuar' }).click()

  await screen.getByPlaceholder('Contexto para os agentes…')
    .fill('Corrigir o bug que quebra o login quando a senha tem caractere especial')

  await vi.waitFor(() => {
    const el = screen.getByTestId('harness-chip').element() as HTMLElement
    expect(el.textContent).toMatch(/^fix ·/)
  })
  await expect.element(screen.getByTestId('harness-type-select')).toHaveValue('fix')

  // corrige manualmente — 1 clique, e nunca mais volta a ser sobrescrito pela heurística
  await screen.getByTestId('harness-type-select').selectOptions('refactor')
  await expect.element(screen.getByTestId('harness-type-select')).toHaveValue('refactor')

  await screen.getByPlaceholder('Contexto para os agentes…')
    .fill('Corrigir o bug que quebra o login quando a senha tem caractere especial - editado')
  await new Promise((resolve) => setTimeout(resolve, 400)) // espera passar a janela de debounce (300ms)
  await expect.element(screen.getByTestId('harness-type-select')).toHaveValue('refactor')
})

test('tooltip do chip lista os 3 sinais de maior peso com o trecho casado', async () => {
  mockTerm({ isRepo: true })
  const screen = await render(<MissionWizard onClose={() => {}} />)
  await screen.getByRole('button', { name: 'Continuar' }).click()
  await screen.getByPlaceholder('Contexto para os agentes…')
    .fill('Corrigir o bug que quebra o login quando a senha tem caractere especial')

  await vi.waitFor(() => {
    const el = screen.getByTestId('harness-chip').element() as HTMLElement
    expect(el.getAttribute('title')).toBeTruthy()
  })
  const title = (screen.getByTestId('harness-chip').element() as HTMLElement).getAttribute('title')!
  expect(title.split('\n').length).toBeLessThanOrEqual(3)
  expect(title).toMatch(/corrig/i)
})

test('confiança baixa (texto vago/curto) não aplica nada — chip fica "não classificado"', async () => {
  mockTerm({ isRepo: true })
  const screen = await render(<MissionWizard onClose={() => {}} />)
  await screen.getByRole('button', { name: 'Continuar' }).click()
  await screen.getByPlaceholder('Contexto para os agentes…').fill('oi tudo bem')

  await vi.waitFor(() => {
    const el = screen.getByTestId('harness-chip').element() as HTMLElement
    expect(el.textContent).toBe('não classificado')
  })
  await expect.element(screen.getByTestId('harness-type-select')).toHaveValue('')
})

test('skills/gates sugeridos aparecem quando um tipo está selecionado', async () => {
  mockTerm({ isRepo: true })
  const screen = await render(<MissionWizard onClose={() => {}} />)
  await screen.getByRole('button', { name: 'Continuar' }).click()
  await screen.getByPlaceholder('Contexto para os agentes…')
    .fill('Documentar o processo de deploy no README.md')

  await vi.waitFor(() => {
    const el = screen.getByTestId('harness-chip').element() as HTMLElement
    expect(el.textContent).toMatch(/^docs ·/)
  })
  await expect.element(screen.getByTestId('harness-suggestion')).toBeVisible()
  await expect.element(screen.getByTestId('harness-suggestion')).toHaveTextContent('readme-updater')
})

test('receita ativa esconde o chip (intake não é texto livre)', async () => {
  useProject.setState({ ...emptyProject, currentProject: '/repos/app', profiles: SQUAD_PROFILES as never })
  mockTerm({ isRepo: false, recipes: [RECIPE] })
  const screen = await render(<MissionWizard onClose={() => {}} />)
  await screen.getByTestId('wizard-recipe-select').selectOptions('Site Factory (da casa)')
  await screen.getByRole('button', { name: 'Continuar' }).click()
  await expect.element(screen.getByTestId('harness-chip-box')).not.toBeInTheDocument()
})

test('squad: chip aceito entra como contexto extra no briefing do maestro', async () => {
  useProject.setState({ ...emptyProject, currentProject: '/repos/app', profiles: SQUAD_PROFILES as never })
  useGrid.setState({ panes: [], activePaneId: null, exited: {}, status: {}, maximizedId: null })
  const invoke = mockTerm({
    isRepo: false,
    create: async (args) => ({
      ok: true,
      mission: {
        id: 'm-chip', name: (args as { name: string }).name, mode: 'squad', status: 'draft',
        intake: (args as { intake: string }).intake, paneIds: [], createdAt: 1,
      },
    }),
  })
  const screen = await render(<MissionWizard onClose={() => {}} />)

  await screen.getByTestId('mode-squad').click()
  await screen.getByRole('button', { name: 'Continuar' }).click()
  await screen.getByPlaceholder('ex: fix auth').fill('squad com harness')
  await screen.getByPlaceholder('Contexto para os agentes…')
    .fill('Corrigir o bug que quebra o login quando a senha tem caractere especial')
  await vi.waitFor(() => {
    const el = screen.getByTestId('harness-chip').element() as HTMLElement
    expect(el.textContent).toMatch(/^fix ·/)
  })
  await screen.getByTestId('maestro-select').selectOptions('Maestro')
  await screen.getByTestId('roster-chip-coder').click()
  await screen.getByRole('button', { name: 'Continuar' }).click()
  await screen.getByTestId('create-mission').click()

  await vi.waitFor(() => { expect(useMissions.getState().activeMissionId).toBe('m-chip') })
  const briefingCall = invoke.mock.calls.find((c) => c[0] === 'mission:injectBriefing')
  expect(briefingCall).toBeTruthy()
  expect((briefingCall![1] as { briefing: string }).briefing).toContain('Classificação sugerida da missão: tipo=fix')
})
