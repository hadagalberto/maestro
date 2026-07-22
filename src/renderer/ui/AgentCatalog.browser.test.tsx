import { render } from 'vitest-browser-react'
import { expect, test, vi, beforeEach } from 'vitest'
import { AgentCatalog, formToEntry } from './AgentCatalog'
import { useProject } from '../store/projectStore'
import type { Profile, ProfileEntry } from '@shared/types'

const emptyState = {
  currentProject: null,
  recentProjects: [],
  trusted: true,
  profiles: [] as Profile[],
  problems: [],
  hasMaestroFile: false,
  defaultProfile: null,
}

// perfil global rico: campos que o Profile resolvido perde (env/discuss/autoRestart)
const rawGlobals: Record<string, ProfileEntry> = {
  claude: {
    command: 'claude',
    env: { A: '1' },
    discuss: { argsTemplate: ['-p', '{{prompt}}'] },
    autoRestart: true,
    role: 'executor',
    model: 'opus',
    effort: 'high',
    skills: ['edit'],
  },
  off: { command: 'x', disabled: true },
}

const catalogProfiles: Profile[] = [
  { id: 'shell', name: 'shell', command: 'bash', args: [], autoStart: false, source: 'preset' },
  {
    id: 'claude',
    name: 'claude',
    command: 'claude',
    args: [],
    autoStart: false,
    source: 'global',
    role: 'executor',
    model: 'opus',
    effort: 'high',
    skills: ['edit'],
    autoRestart: true,
  },
  {
    id: 'api',
    name: 'API',
    command: 'npm',
    args: [],
    autoStart: false,
    source: 'project',
    role: 'scout',
  },
]

let invoke: ReturnType<typeof vi.fn>

beforeEach(() => {
  invoke = vi.fn(async (channel: string) => {
    if (channel === 'profiles:getGlobal') return { ...rawGlobals }
    return emptyState
  })
  ;(window as unknown as { term: unknown }).term = { invoke }
  useProject.setState({ ...emptyState, profiles: catalogProfiles } as never)
})

test('lista 3 fontes com badges de source e role', async () => {
  const screen = await render(<AgentCatalog onClose={() => {}} />)
  await expect.element(screen.getByText('shell')).toBeVisible()
  await expect.element(screen.getByText('API')).toBeVisible()
  await expect.element(screen.getByTestId('source-shell')).toHaveTextContent('preset')
  await expect.element(screen.getByTestId('source-claude')).toHaveTextContent('global')
  await expect.element(screen.getByTestId('source-api')).toHaveTextContent('projeto')
  await expect.element(screen.getByTestId('role-claude')).toHaveTextContent('executor')
  await expect.element(screen.getByTestId('role-api')).toHaveTextContent('scout')
  await expect.element(screen.getByTestId('model-claude')).toHaveTextContent('opus')
  await expect.element(screen.getByTestId('effort-claude')).toHaveTextContent('high')
  await expect.element(screen.getByTestId('skills-claude')).toHaveTextContent('1 skill')
})

test('preset é read-only e oferece duplicar como global', async () => {
  const screen = await render(<AgentCatalog onClose={() => {}} />)
  // preset não tem botão editar
  const editBtns = screen.getByRole('button', { name: 'editar' })
  // só o global "claude" tem editar (off é disabled listado também)
  await expect.element(editBtns.first()).toBeVisible()
  await expect.element(screen.getByRole('button', { name: 'duplicar como global' })).toBeVisible()
  // projeto não tem editar/duplicar
  await expect.element(screen.getByText('edite o maestro.yml')).toBeVisible()
})

test('duplicar como global copia o entry com sufixo no id', async () => {
  const screen = await render(<AgentCatalog onClose={() => {}} />)
  await screen.getByRole('button', { name: 'duplicar como global' }).click()
  const call = invoke.mock.calls.find((c) => c[0] === 'profiles:setGlobal')
  expect(call).toBeTruthy()
  const sent = call![1].profiles as Record<string, ProfileEntry>
  expect(sent['shell-global']).toMatchObject({ command: 'bash' })
  expect(sent.claude).toEqual(rawGlobals.claude) // existentes intactos
})

test('editar global monta ProfileEntry completo sem descartar campos', async () => {
  const screen = await render(<AgentCatalog onClose={() => {}} />)
  await screen.getByRole('button', { name: 'editar' }).first().click()
  await expect.element(screen.getByTestId('agent-form')).toBeVisible()
  // altera role/model e salva
  await screen.getByLabelText('role').selectOptions('scout')
  await screen.getByLabelText('model').fill('sonnet')
  await screen.getByLabelText('effort').selectOptions('low')
  await screen.getByLabelText('skills').fill('read, search')
  await screen.getByRole('button', { name: 'salvar' }).click()
  const call = invoke.mock.calls.find((c) => c[0] === 'profiles:setGlobal')
  expect(call).toBeTruthy()
  const sent = call![1].profiles as Record<string, ProfileEntry>
  // campos novos
  expect(sent.claude).toMatchObject({
    command: 'claude',
    role: 'scout',
    model: 'sonnet',
    effort: 'low',
    skills: ['read', 'search'],
    autoRestart: true,
  })
  // campos fora do form preservados (env + discuss)
  expect(sent.claude.env).toEqual({ A: '1' })
  expect(sent.claude.discuss).toEqual({ argsTemplate: ['-p', '{{prompt}}'] })
  // outros globais intactos
  expect(sent.off).toEqual(rawGlobals.off)
})

test('novo global com yolo → profiles:setGlobal com yolo:true', async () => {
  const screen = await render(<AgentCatalog onClose={() => {}} />)
  await screen.getByRole('button', { name: '+ novo' }).click()
  await screen.getByLabelText('id').fill('myc')
  await screen.getByLabelText('command').fill('claude-bin')
  await screen.getByLabelText('yolo').click()
  await screen.getByRole('button', { name: 'salvar' }).click()
  const call = invoke.mock.calls.find((c) => c[0] === 'profiles:setGlobal')
  expect(call).toBeTruthy()
  expect(call![1].profiles.myc.yolo).toBe(true)
  expect(call![1].profiles.myc.command).toBe('claude-bin')
  // existentes preservados
  expect(call![1].profiles.claude).toEqual(rawGlobals.claude)
})

test('remover um perfil preserva os demais na íntegra', async () => {
  const screen = await render(<AgentCatalog onClose={() => {}} />)
  await expect.element(screen.getByText('(desabilitado)')).toBeVisible()
  await screen.getByRole('button', { name: 'remover' }).first().click()
  const call = invoke.mock.calls.find((c) => c[0] === 'profiles:setGlobal')
  expect(call).toBeTruthy()
  const sent = call![1].profiles as Record<string, ProfileEntry>
  expect(Object.keys(sent)).toEqual(['off'])
  expect(sent.off).toEqual(rawGlobals.off)
})

test('formToEntry preserva env/discuss do base e aplica campos do form', () => {
  const base: ProfileEntry = {
    command: 'old',
    env: { K: 'v' },
    discuss: { argsTemplate: ['-p'] },
    disabled: true,
  }
  const entry = formToEntry(
    {
      id: 'x',
      name: 'X',
      command: 'claude',
      args: '--foo bar',
      cwd: '/tmp',
      color: '#fff',
      yolo: true,
      autoStart: true,
      autoRestart: false,
      role: 'orchestrator',
      model: 'opus',
      effort: 'medium',
      skills: 'a, b',
    },
    base,
  )
  expect(entry).toEqual({
    command: 'claude',
    name: 'X',
    args: ['--foo', 'bar'],
    cwd: '/tmp',
    color: '#fff',
    yolo: true,
    autoStart: true,
    autoRestart: undefined,
    role: 'orchestrator',
    model: 'opus',
    effort: 'medium',
    skills: ['a', 'b'],
    env: { K: 'v' },
    discuss: { argsTemplate: ['-p'] },
    disabled: true,
  })
})
