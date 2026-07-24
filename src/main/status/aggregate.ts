// Agregação PURA do StatusService: monta o StatusSnapshot a partir de fixtures já lidas
// (missões/tasks/handoffs/telemetria/panes vivos) — nenhum I/O, nenhum estado. O
// StatusService (statusService.ts) é a casca stateful que junta os dados reais das fontes
// (MissionStore/HandoffStore/AgentTree/TelemetryService) e chama isto a cada recompute.
import type { PaneStatus, AgentRole } from '@shared/types'
import type { Mission, MissionTask } from '@shared/missions'
import type { Handoff } from '@shared/queen'
import type { TelemetrySnapshot } from '@shared/telemetry'
import type { StatusSnapshot, MissionStatusView, PaneStatusView, PaneProgress } from '@shared/status'

// Mesmo valor do IDLE_MS do renderer (paneLifecycle.ts) — best-effort: o sinal aqui é só
// "tempo desde o último onData", sem o 'quiet' explícito nem o 'task-done' (BEL/OSC 9/777)
// que o renderer detecta via xterm.js. Ver desvios documentados no statusService.
export const DEFAULT_IDLE_MS = 4000
export const DEFAULT_HANDOFFS_PER_MISSION = 5

export interface PaneRuntimeInfo {
  paneId: string
  name: string
  role?: AgentRole
  status: 'running' | 'exited'
  exitCode?: number
  /** null = ainda nenhum output visto (pane recém-spawnado). */
  lastOutputAt: number | null
  currentStep?: string
}

/** Subconjunto de PaneStatus que o main consegue derivar só de (status do AgentTree +
 *  silêncio desde o último onData). 'closing'/'hibernated' são ações do usuário que hoje só
 *  o renderer conhece — nunca emitidos aqui (desvio documentado no statusService). */
export function deriveLifecycle(
  status: 'running' | 'exited',
  exitCode: number | undefined,
  lastOutputAt: number | null,
  now: number,
  idleMs: number,
): PaneStatus {
  if (status === 'exited') return exitCode === 0 ? 'done' : 'error'
  if (lastOutputAt == null) return 'starting'
  return now - lastOutputAt > idleMs ? 'idle' : 'working'
}

function derivePaneProgress(lifecycle: PaneStatus, tasksForPane: MissionTask[]): PaneProgress {
  if (tasksForPane.length > 0) {
    const done = tasksForPane.filter((t) => t.estado === 'done').length
    return { done, total: tasksForPane.length, source: 'tasks' }
  }
  // sem tasks atribuídas ao pane (paneId) — fallback grosseiro pelo lifecycle: binário
  // "ainda não terminou" (0/1) vs "terminou" (1/1, done ou error contam como concluído).
  const finished = lifecycle === 'done' || lifecycle === 'error'
  return { done: finished ? 1 : 0, total: 1, source: 'lifecycle' }
}

function buildPaneView(
  pane: PaneRuntimeInfo,
  telemetry: TelemetrySnapshot,
  tasksForPane: MissionTask[],
  now: number,
  idleMs: number,
  lastHandoffAt: number | undefined,
): PaneStatusView {
  const lifecycle = deriveLifecycle(pane.status, pane.exitCode, pane.lastOutputAt, now, idleMs)
  const tel = telemetry[pane.paneId]
  return {
    paneId: pane.paneId,
    name: pane.name,
    role: pane.role,
    agentName: pane.name,
    lifecycle,
    currentStep: pane.currentStep,
    progress: derivePaneProgress(lifecycle, tasksForPane),
    tokens: { in: tel?.tokensIn ?? 0, out: tel?.tokensOut ?? 0, cacheRead: tel?.cacheRead ?? 0, cacheWrite: tel?.cacheWrite ?? 0 },
    costUsd: tel?.costUsd ?? null,
    lastHandoffAt,
  }
}

export interface AggregateInput {
  missions: Mission[]
  /** tasks de TODAS as missões acima (pré-filtradas por projectRoot pelo chamador). */
  tasks: MissionTask[]
  /** handoffs do projeto (qualquer missão), MRU (mais recente primeiro) — mesma ordem de
   *  HandoffStore.list(). */
  handoffs: Handoff[]
  /** TODOS os panes vivos do processo (AgentTree.all()), não só os anexados a missão. */
  panes: PaneRuntimeInfo[]
  telemetry: TelemetrySnapshot
  now: number
  idleMs?: number
  handoffsPerMission?: number
}

export function aggregateStatus(input: AggregateInput): StatusSnapshot {
  const idleMs = input.idleMs ?? DEFAULT_IDLE_MS
  const handoffsPerMission = input.handoffsPerMission ?? DEFAULT_HANDOFFS_PER_MISSION
  const paneById = new Map(input.panes.map((p) => [p.paneId, p]))

  const lastHandoffAtByPane = new Map<string, number>()
  for (const h of input.handoffs) {
    const ts = h.acceptedAt ?? h.createdAt
    for (const id of [h.from.terminalId, h.to]) {
      const cur = lastHandoffAtByPane.get(id)
      if (cur == null || ts > cur) lastHandoffAtByPane.set(id, ts)
    }
  }

  const attachedPaneIds = new Set<string>()
  const missions: MissionStatusView[] = input.missions.map((m) => {
    const missionTasks = input.tasks.filter((t) => t.missionId === m.id)
    const tasksByPane = new Map<string, MissionTask[]>()
    for (const t of missionTasks) {
      if (!t.paneId) continue
      const list = tasksByPane.get(t.paneId) ?? []
      list.push(t)
      tasksByPane.set(t.paneId, list)
    }
    const panes: PaneStatusView[] = []
    for (const paneId of m.paneIds) {
      attachedPaneIds.add(paneId)
      const pane = paneById.get(paneId)
      if (!pane) continue // pane já não está mais vivo no AgentTree (ex.: removido fora de ordem)
      panes.push(buildPaneView(pane, input.telemetry, tasksByPane.get(paneId) ?? [], input.now, idleMs, lastHandoffAtByPane.get(paneId)))
    }
    const handoffsRecentes = input.handoffs.filter((h) => h.missionId === m.id).slice(0, handoffsPerMission)
    const custoTotal = panes.reduce((sum, p) => sum + (p.costUsd ?? 0), 0)
    return {
      id: m.id,
      name: m.name,
      status: m.status,
      gateReason: m.gateReason,
      tasks: { done: missionTasks.filter((t) => t.estado === 'done').length, total: missionTasks.length },
      panes,
      handoffsRecentes,
      custoTotal,
    }
  })

  const orphanPanes: PaneStatusView[] = input.panes
    .filter((p) => !attachedPaneIds.has(p.paneId))
    .map((p) => buildPaneView(p, input.telemetry, [], input.now, idleMs, lastHandoffAtByPane.get(p.paneId)))

  return { missions, orphanPanes }
}
