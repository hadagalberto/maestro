import { render } from 'vitest-browser-react'
import { expect, test, beforeEach, vi } from 'vitest'
import type { MissionTask, MissionView } from '@shared/missions'
import type { Handoff } from '@shared/queen'
import { TasksPanel } from './TasksPanel'
import { useMissions } from '../store/missionStore'

const handoff = (id: string, agentName: string, status: Handoff['status'], summary: string): Handoff => ({
  id, missionId: 'm1', projectRoot: '/p', from: { terminalId: 'w', agentName }, to: 'orch',
  status, summary, artifacts: [{ description: 'x' }], createdAt: 1, acceptedAt: 1,
})

let handoffList: Handoff[] = []

const mission = (partial: Partial<MissionView> & { id: string; name: string }): MissionView => ({
  mode: 'free',
  status: 'running',
  intake: '',
  paneIds: [],
  createdAt: 1,
  ...partial,
})

const task = (partial: Partial<MissionTask> & { id: string; missionId: string }): MissionTask => ({
  titulo: partial.id,
  estado: 'todo',
  autor: 'agente',
  createdAt: 1,
  updatedAt: 1,
  ...partial,
})

let pushCb: (() => void) | null = null

beforeEach(() => {
  pushCb = null
  handoffList = []
  const invoke = vi.fn().mockImplementation(async (ch: string) => {
    if (ch === 'mission:list') return useMissions.getState().missions
    if (ch === 'tasks:list') return useMissions.getState().tasks
    if (ch === 'handoffs:list') return handoffList
    return undefined
  })
  ;(window as unknown as { term: object }).term = {
    invoke,
    onMissionsChanged: (cb: () => void) => {
      pushCb = cb
      return () => {
        pushCb = null
      }
    },
    onHandoffsChanged: () => () => {},
  }
  useMissions.setState({
    missions: [
      mission({ id: 'm1', name: 'Auth fix' }),
      mission({ id: 'm2', name: 'Outra', status: 'draft' }),
      mission({ id: 'm-arch', name: 'Velha', status: 'archived' }),
    ],
    tasks: [
      task({ id: 't-todo', missionId: 'm1', titulo: 'escrever testes', estado: 'todo', autor: 'cli-a' }),
      task({ id: 't-doing', missionId: 'm1', titulo: 'implementar handler', estado: 'doing', autor: 'cli-b' }),
      task({ id: 't-done', missionId: 'm1', titulo: 'abrir PR', estado: 'done', autor: 'cli-a' }),
      task({ id: 't-other', missionId: 'm2', titulo: 'outra missão', estado: 'todo', autor: 'cli-c' }),
    ],
    activeMissionId: 'm1',
  })
})

test('3 colunas com contadores e cards da missão ativa', async () => {
  const screen = await render(<TasksPanel onClose={() => {}} />)
  await expect.element(screen.getByTestId('tasks-panel')).toBeVisible()
  await expect.element(screen.getByTestId('tasks-board')).toBeVisible()

  await expect.element(screen.getByTestId('tasks-col-todo')).toBeVisible()
  await expect.element(screen.getByTestId('tasks-col-doing')).toBeVisible()
  await expect.element(screen.getByTestId('tasks-col-done')).toBeVisible()

  await expect.element(screen.getByTestId('tasks-count-todo')).toHaveTextContent('1')
  await expect.element(screen.getByTestId('tasks-count-doing')).toHaveTextContent('1')
  await expect.element(screen.getByTestId('tasks-count-done')).toHaveTextContent('1')

  await expect.element(screen.getByText('escrever testes')).toBeVisible()
  await expect.element(screen.getByText('implementar handler')).toBeVisible()
  await expect.element(screen.getByText('abrir PR')).toBeVisible()
  await expect.element(screen.getByTestId('task-card-t-todo')).toBeVisible()
  await expect.element(screen.getByTestId('task-card-t-doing')).toBeVisible()
  await expect.element(screen.getByTestId('task-card-t-done')).toBeVisible()
  // autor nos cards
  expect(document.querySelector('[data-testid="task-card-t-todo"]')!.textContent).toContain('cli-a')
  expect(document.querySelector('[data-testid="task-card-t-doing"]')!.textContent).toContain('cli-b')
  // task de outra missão não aparece
  expect(document.body.textContent).not.toContain('outra missão')
})

test('read-only: sem controles de mutação de tasks', async () => {
  await render(<TasksPanel onClose={() => {}} />)
  await vi.waitFor(() => {
    expect(document.querySelector('[data-testid="tasks-board"]')).toBeTruthy()
  })

  // seletor de missão ok; sem input/textarea/checkbox de mutação
  expect(document.querySelectorAll('input').length).toBe(0)
  expect(document.querySelectorAll('textarea').length).toBe(0)
  expect(document.querySelectorAll('[type="checkbox"]').length).toBe(0)
  // sem botões de add/delete/drag handles nas colunas
  const board = document.querySelector('[data-testid="tasks-board"]')!
  expect(board.querySelectorAll('button').length).toBe(0)
  expect(board.querySelectorAll('[draggable="true"]').length).toBe(0)
  // hint de read-only
  expect(document.body.textContent).toContain('só os agentes movem os itens')
})

test('re-render no push missions:changed', async () => {
  const screen = await render(<TasksPanel onClose={() => {}} />)
  await expect.element(screen.getByText('escrever testes')).toBeVisible()
  await expect.element(screen.getByTestId('tasks-count-todo')).toHaveTextContent('1')

  // agente cria nova task via MCP → store atualiza → push
  useMissions.setState({
    tasks: [
      ...useMissions.getState().tasks,
      task({
        id: 't-new',
        missionId: 'm1',
        titulo: 'nova task do agente',
        estado: 'todo',
        autor: 'cli-x',
        createdAt: 99,
      }),
    ],
  })
  expect(pushCb).toBeTruthy()
  pushCb!()

  await expect.element(screen.getByText('nova task do agente')).toBeVisible()
  await expect.element(screen.getByTestId('tasks-count-todo')).toHaveTextContent('2')
})

test('seletor filtra por missão e oculta arquivadas', async () => {
  const screen = await render(<TasksPanel onClose={() => {}} />)
  const select = document.querySelector('[data-testid="tasks-mission-select"]') as HTMLSelectElement
  expect(select).toBeTruthy()
  // arquivada não entra nas options
  expect(Array.from(select.options).map((o) => o.text)).not.toContain('Velha')

  select.value = 'm2'
  select.dispatchEvent(new Event('change', { bubbles: true }))

  await expect.element(screen.getByText('outra missão')).toBeVisible()
  expect(document.body.textContent).not.toContain('escrever testes')
  await expect.element(screen.getByTestId('tasks-count-todo')).toHaveTextContent('1')
  await expect.element(screen.getByTestId('tasks-count-doing')).toHaveTextContent('0')
})

test('feed de handoffs vazio mostra placeholder', async () => {
  handoffList = []
  const screen = await render(<TasksPanel onClose={() => {}} />)
  await expect.element(screen.getByTestId('handoffs-feed')).toBeVisible()
  await expect.element(screen.getByTestId('handoffs-empty')).toBeVisible()
})

test('feed lista handoffs com agente, status e summary', async () => {
  handoffList = [
    handoff('h1', 'reviewer-1', 'done', 'implementei o login'),
    handoff('h2', 'scout-2', 'blocked', 'travado no build'),
  ]
  const screen = await render(<TasksPanel onClose={() => {}} />)
  await expect.element(screen.getByTestId('handoff-h1')).toBeVisible()
  await expect.element(screen.getByText('reviewer-1')).toBeVisible()
  await expect.element(screen.getByText('implementei o login')).toBeVisible()
  await expect.element(screen.getByText('travado no build')).toBeVisible()
})
