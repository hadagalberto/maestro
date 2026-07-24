import { render } from 'vitest-browser-react'
import { expect, test, beforeEach, vi } from 'vitest'
import type { MissionTask, MissionView } from '@shared/missions'
import { MissionSidebar, missionStatusColor } from './MissionSidebar'
import { useMissions } from '../store/missionStore'
import { useStatus } from '../store/statusStore'

const mission = (partial: Partial<MissionView> & { id: string; name: string }): MissionView => ({
  mode: 'free',
  status: 'draft',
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

const toRgb = (hex: string) => {
  const n = parseInt(hex.slice(1), 16)
  return `rgb(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255})`
}

beforeEach(() => {
  const invoke = vi.fn().mockImplementation(async (ch: string) => {
    if (ch === 'mission:list') return useMissions.getState().missions
    if (ch === 'tasks:list') return useMissions.getState().tasks
    if (ch === 'mission:archive') return { ok: true, paneIds: [] }
    if (ch === 'git:status') {
      return { isRepo: false, branch: null, ahead: 0, behind: 0, hasRemote: false, staged: [], unstaged: [] }
    }
    return undefined
  })
  ;(window as unknown as { term: object }).term = {
    invoke,
    onMissionsChanged: (cb: () => void) => {
      void cb
      return () => {}
    },
  }
  useMissions.setState({
    missions: [
      mission({ id: 'm-draft', name: 'Rascunho', status: 'draft' }),
      mission({ id: 'm-run', name: 'Em curso', status: 'running' }),
      mission({
        id: 'm-wt',
        name: 'Com worktree',
        status: 'gate',
        worktreePath: '/tmp/repo-worktrees/fix-abc',
        worktreeMissing: true,
      }),
      mission({ id: 'm-done', name: 'Feita', status: 'done' }),
      mission({ id: 'm-arch', name: 'Velha', status: 'archived' }),
    ],
    tasks: [
      task({ id: 't1', missionId: 'm-run', estado: 'done' }),
      task({ id: 't2', missionId: 'm-run', estado: 'doing' }),
      task({ id: 't3', missionId: 'm-run', estado: 'todo' }),
    ],
    activeMissionId: null,
  })
  useStatus.setState({ snapshot: { missions: [], orphanPanes: [] } })
})

test('barra fina de progresso reflete done/total da missão', async () => {
  const screen = await render(<MissionSidebar />)
  await vi.waitFor(() => {
    const bar = screen.getByTestId('mission-progress-bar-m-run').element() as HTMLElement
    expect(bar.getAttribute('data-done')).toBe('1')
    expect(bar.getAttribute('data-total')).toBe('3')
    const fill = bar.firstElementChild as HTMLElement
    expect(fill.style.width).toBe('33%')
  })
  // missão sem tasks não desenha a barra
  expect(document.querySelector('[data-testid="mission-progress-bar-m-draft"]')).toBeNull()
})

test('barra de progresso prefere o snapshot do StatusService quando disponível', async () => {
  useStatus.setState({
    snapshot: {
      missions: [{
        id: 'm-run', name: 'Em curso', status: 'running', tasks: { done: 2, total: 4 },
        custoTotal: 0, panes: [], handoffsRecentes: [],
      }],
      orphanPanes: [],
    },
  })
  const screen = await render(<MissionSidebar />)
  await vi.waitFor(() => {
    expect(screen.getByText('2/4').element()).toBeTruthy()
    const bar = screen.getByTestId('mission-progress-bar-m-run').element() as HTMLElement
    expect(bar.getAttribute('data-done')).toBe('2')
    expect(bar.getAttribute('data-total')).toBe('4')
  })
})

test('lista missões ativas com botão + Nova Missão (arquivadas ocultas por padrão)', async () => {
  const screen = await render(<MissionSidebar />)
  await expect.element(screen.getByText('Missões')).toBeVisible()
  await expect.element(screen.getByText('+ Nova Missão')).toBeVisible()
  await expect.element(screen.getByText('Rascunho')).toBeVisible()
  await expect.element(screen.getByText('Em curso')).toBeVisible()
  await expect.element(screen.getByText('Com worktree')).toBeVisible()
  await expect.element(screen.getByText('Feita')).toBeVisible()
  // arquivada ocultada
  expect(document.body.textContent).not.toContain('Velha')
  await expect.element(screen.getByText('mostrar arquivadas')).toBeVisible()
})

test('dot usa a paleta de status por missão', async () => {
  await render(<MissionSidebar />)
  await vi.waitFor(() => {
    const draft = document.querySelector('[data-status="draft"]') as HTMLElement | null
    const running = document.querySelector('[data-status="running"]') as HTMLElement | null
    const gate = document.querySelector('[data-status="gate"]') as HTMLElement | null
    const done = document.querySelector('[data-status="done"]') as HTMLElement | null
    expect(draft).toBeTruthy()
    expect(running).toBeTruthy()
    expect(gate).toBeTruthy()
    expect(done).toBeTruthy()
    expect(draft!.style.background).toBe(toRgb(missionStatusColor.draft))
    expect(running!.style.background).toBe(toRgb(missionStatusColor.running))
    expect(gate!.style.background).toBe(toRgb(missionStatusColor.gate))
    expect(done!.style.background).toBe(toRgb(missionStatusColor.done))
  })
})

test('badge worktreeMissing fica vermelho e tem tooltip com o path', async () => {
  await render(<MissionSidebar />)
  await vi.waitFor(() => {
    const badge = document.querySelector('[data-testid="worktree-badge-m-wt"]') as HTMLElement | null
    expect(badge).toBeTruthy()
    expect(badge!.textContent).toBe('⎇')
    expect(badge!.className).toMatch(/text-red-400/)
    expect(badge!.title).toContain('/tmp/repo-worktrees/fix-abc')
  })
})

test('+ Nova Missão abre o slot do wizard', async () => {
  const screen = await render(<MissionSidebar />)
  await screen.getByText('+ Nova Missão').click()
  await expect.element(screen.getByTestId('mission-wizard-slot')).toBeVisible()
})

test('clique seleciona e desmarca a missão ativa', async () => {
  const screen = await render(<MissionSidebar />)
  await screen.getByText('Em curso').click()
  expect(useMissions.getState().activeMissionId).toBe('m-run')
  await screen.getByText('Em curso').click()
  expect(useMissions.getState().activeMissionId).toBeNull()
})

test('contador de tasks done/total na linha da missão', async () => {
  const screen = await render(<MissionSidebar />)
  await expect.element(screen.getByText('1/3')).toBeVisible()
})

test('missão em gate mostra banner com reason e botões Aprovar/Rejeitar', async () => {
  useMissions.setState({
    missions: [mission({ id: 'm-gate', name: 'Gate', status: 'gate', gateReason: 'plano pronto — aprovar?' })],
    tasks: [],
    activeMissionId: null,
  })
  const screen = await render(<MissionSidebar />)
  await expect.element(screen.getByTestId('gate-banner-m-gate')).toBeVisible()
  await expect.element(screen.getByTestId('gate-reason-m-gate')).toHaveTextContent('plano pronto')
  await expect.element(screen.getByTestId('gate-approve-m-gate')).toBeVisible()
  await expect.element(screen.getByTestId('gate-reject-m-gate')).toBeVisible()
})

test('Aprovar chama mission:gate {approve:true}', async () => {
  const invoke = vi.fn().mockResolvedValue(undefined)
  ;(window as unknown as { term: object }).term = {
    invoke: (ch: string, args?: unknown) => {
      if (ch === 'mission:list') return Promise.resolve(useMissions.getState().missions)
      if (ch === 'tasks:list') return Promise.resolve(useMissions.getState().tasks)
      return invoke(ch, args)
    },
    onMissionsChanged: () => () => {},
  }
  useMissions.setState({
    missions: [mission({ id: 'm-gate', name: 'Gate', status: 'gate', gateReason: 'ok?' })],
    tasks: [],
    activeMissionId: null,
  })
  const screen = await render(<MissionSidebar />)
  await screen.getByTestId('gate-approve-m-gate').click()
  await vi.waitFor(() => {
    expect(invoke).toHaveBeenCalledWith('mission:gate', expect.objectContaining({ id: 'm-gate', approve: true }))
  })
})

test('Rejeitar envia a nota digitada', async () => {
  const invoke = vi.fn().mockResolvedValue(undefined)
  ;(window as unknown as { term: object }).term = {
    invoke: (ch: string, args?: unknown) => {
      if (ch === 'mission:list') return Promise.resolve(useMissions.getState().missions)
      if (ch === 'tasks:list') return Promise.resolve(useMissions.getState().tasks)
      return invoke(ch, args)
    },
    onMissionsChanged: () => () => {},
  }
  useMissions.setState({
    missions: [mission({ id: 'm-gate', name: 'Gate', status: 'gate' })],
    tasks: [],
    activeMissionId: null,
  })
  const screen = await render(<MissionSidebar />)
  await screen.getByTestId('gate-note-m-gate').fill('faltou testar')
  await screen.getByTestId('gate-reject-m-gate').click()
  await vi.waitFor(() => {
    expect(invoke).toHaveBeenCalledWith('mission:gate', expect.objectContaining({ id: 'm-gate', approve: false, note: 'faltou testar' }))
  })
})
