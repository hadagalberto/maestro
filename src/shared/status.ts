// StatusService (F8 — cockpit de orquestração, inspirado no Overclock): agrega, ao vivo,
// tudo que hoje está espalhado (paneLifecycle/gridStore no renderer, telemetria, missões/
// tasks, handoffs) numa visão única por missão e por pane. Vive main-side porque agrega
// fontes main-only (TelemetryService, MissionStore, HandoffStore, AgentTree) — o renderer
// só consome via IPC/push (status:get + status:changed), nunca recomputa.
//
// `lifecycle` reusa PaneStatus (@shared/types) mas o StatusService só deriva um SUBCONJUNTO
// dele (starting/working/idle/done/error) — 'closing'/'hibernated' são estados que hoje só o
// renderer conhece (ação do usuário, não sinal de PTY) e não são reproduzidos aqui (ver
// statusService.ts). currentStep é heurístico/best-effort (tail do output do PTY,
// ver main/status/currentStep.ts) — nunca uma leitura confiável do estado interno do agente.
import type { AgentRole, PaneStatus } from './types'
import type { Mission, MissionStatus, MissionTask } from './missions'
import type { Handoff } from './queen'

/** Progresso de um pane: por tasks (fiel, "3/15") quando a missão atribui tasks ao pane via
 *  paneId; senão um fallback grosseiro derivado do lifecycle (0/1 trabalhando, 1/1 concluído). */
export interface PaneProgress {
  done: number
  total: number
  source: 'tasks' | 'lifecycle'
}

export interface PaneStatusView {
  paneId: string
  name: string
  role?: AgentRole
  /** hoje igual a `name` (AgentTree não distingue nome-do-pane de nome-do-agente) — campo
   *  próprio mantido pois roster/handoffs podem divergir no futuro. */
  agentName?: string
  lifecycle: PaneStatus
  currentStep?: string
  progress: PaneProgress
  tokens: { in: number; out: number; cacheRead: number; cacheWrite: number }
  costUsd: number | null
  lastHandoffAt?: number
}

export interface MissionStatusView {
  id: string
  name: string
  status: MissionStatus
  gateReason?: string
  tasks: { done: number; total: number }
  panes: PaneStatusView[]
  handoffsRecentes: Handoff[]
  custoTotal: number
}

export interface StatusSnapshot {
  missions: MissionStatusView[]
  /** panes vivos (AgentTree) que não pertencem a nenhuma mission.paneIds do projeto atual. */
  orphanPanes: PaneStatusView[]
}

export type { Mission, MissionTask }
