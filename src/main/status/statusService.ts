// StatusService (F8 — cockpit de orquestração): casca stateful que junta as fontes que já
// existem (MissionStore, HandoffStore, AgentTree, TelemetryService) + o tracking de
// currentStep alimentado pelo tap onData do PtyHostBridge, e chama aggregate.ts (puro) a
// cada recompute. Push debounced em 'status:changed' (main/index.ts) + IPC status:get
// (hidratação inicial) — mesmo par de padrões de TelemetryService (emit + snapshot()).
//
// Desvios documentados (impraticável fazer diferente sem acesso ao FSM do renderer):
// - lifecycle é um SUBCONJUNTO de PaneStatus (starting/working/idle/done/error) — main não
//   vê 'closing' (ação do usuário) nem 'hibernated' (flag do PaneConfig persistido, não
//   consultado aqui); nunca emitidos.
// - 'idle' é só silêncio > idleMs desde o último onData — não tenta detectar BEL/OSC 9/777
//   (heurística de "tarefa concluída" que só o taskSignal do renderer faz sobre o parser real
//   do xterm.js); um pane 'idle' pode estar apenas aguardando input longo, não "pronto".
import type { MissionStore } from '../missions/missionStore'
import type { HandoffStore } from '../queen/handoffStore'
import type { AgentTree, AgentNode } from '../queen/agentTree'
import type { TelemetrySnapshot } from '@shared/telemetry'
import type { StatusSnapshot } from '@shared/status'
import { aggregateStatus, DEFAULT_IDLE_MS, DEFAULT_HANDOFFS_PER_MISSION, type PaneRuntimeInfo } from './aggregate'
import { feedCurrentStep, INITIAL_STEP_STATE, type StepFeedState } from './currentStep'

export interface StatusServiceDeps {
  currentProject: () => string | null
  missions: Pick<MissionStore, 'list' | 'listTasks'>
  handoffs: Pick<HandoffStore, 'list'>
  agentTree: Pick<AgentTree, 'get' | 'all'>
  telemetry: { snapshot: () => TelemetrySnapshot }
  emit: (snap: StatusSnapshot) => void
  now?: () => number
  /** default 500ms — o tap de PTY é ruidoso (várias chunks/segundo); coalesce em uma
   *  emissão por janela em vez de recomputar a cada byte. */
  debounceMs?: number
  idleMs?: number
  handoffsPerMission?: number
  /** quantos handoffs do projeto buscar por recompute antes do slice por missão (default
   *  200 — HandoffStore.list default é só 20; aqui cobrimos várias missões de uma vez). */
  handoffsFetchLimit?: number
}

interface PaneRuntime {
  step: StepFeedState
  lastOutputAt: number | null
}

export class StatusService {
  private readonly now: () => number
  private readonly debounceMs: number
  private readonly idleMs: number
  private readonly handoffsPerMission: number
  private readonly handoffsFetchLimit: number
  private runtime = new Map<string, PaneRuntime>()
  private timer: ReturnType<typeof setTimeout> | null = null

  constructor(private deps: StatusServiceDeps) {
    this.now = deps.now ?? (() => Date.now())
    this.debounceMs = deps.debounceMs ?? 500
    this.idleMs = deps.idleMs ?? DEFAULT_IDLE_MS
    this.handoffsPerMission = deps.handoffsPerMission ?? DEFAULT_HANDOFFS_PER_MISSION
    this.handoffsFetchLimit = deps.handoffsFetchLimit ?? 200
  }

  /** pty:create — (re)inicia o tracking do pane (spawn/auto-restart); idempotente. */
  paneOpened(id: string): void {
    this.runtime.set(id, { step: { ...INITIAL_STEP_STATE }, lastOutputAt: null })
    this.markDirty()
  }

  /** pty:kill — pane saiu do grid; limpa o tracking (senão cresce pra sempre). */
  paneRemoved(id: string): void {
    this.runtime.delete(id)
    this.markDirty()
  }

  /** Alimentado pelo MESMO tap onData que já serve briefing.noteData/telemetry.paneOutput —
   *  ver index.ts. NÃO cria um segundo listener no PtyHostBridge (só 1 slot onData). */
  noteOutput(id: string, data: string): void {
    const r = this.runtime.get(id) ?? { step: { ...INITIAL_STEP_STATE }, lastOutputAt: null }
    r.step = feedCurrentStep(r.step, data)
    r.lastOutputAt = this.now()
    this.runtime.set(id, r)
    this.markDirty()
  }

  /** Agenda um recompute+push debounced. Chamado pelo tap de PTY e pelos pontos de mudança
   *  das fontes existentes (missions:changed/handoffs:changed/history:changed — ver
   *  index.ts). Coalesce: uma janela já pendente = no-op — garante progresso mesmo sob
   *  ruído constante em vez de resetar o timer a cada chamada (nunca "starva"). */
  markDirty(): void {
    if (this.timer) return
    const t = setTimeout(() => {
      this.timer = null
      this.deps.emit(this.snapshot())
    }, this.debounceMs)
    if (typeof (t as unknown as { unref?: () => void }).unref === 'function') {
      (t as unknown as { unref: () => void }).unref()
    }
    this.timer = t
  }

  /** Síncrono — usado pelo handler IPC status:get (hidratação inicial do painel). */
  snapshot(): StatusSnapshot {
    const root = this.deps.currentProject()
    if (!root) return { missions: [], orphanPanes: [] }
    const missions = this.deps.missions.list(root)
    const tasks = this.deps.missions.listTasks(root)
    const handoffs = this.deps.handoffs.list({ projectRoot: root, limit: this.handoffsFetchLimit })
    const telemetry = this.deps.telemetry.snapshot()
    return aggregateStatus({
      missions,
      tasks,
      handoffs,
      panes: this.livePanes(),
      telemetry,
      now: this.now(),
      idleMs: this.idleMs,
      handoffsPerMission: this.handoffsPerMission,
    })
  }

  private livePanes(): PaneRuntimeInfo[] {
    const out: PaneRuntimeInfo[] = []
    const seen = new Set<string>()
    for (const id of this.runtime.keys()) {
      const node = this.deps.agentTree.get(id)
      if (!node) continue // já removido do AgentTree — paneRemoved deveria ter limpado; defensivo
      seen.add(id)
      out.push(this.toRuntimeInfo(id, node))
    }
    // nós do AgentTree que nunca passaram por paneOpened (ex.: restaurados do disco no boot
    // — ver AgentTree ctor) entram sem currentStep/lastOutputAt (best-effort).
    for (const node of this.deps.agentTree.all()) {
      if (seen.has(node.id)) continue
      out.push(this.toRuntimeInfo(node.id, node))
    }
    return out
  }

  private toRuntimeInfo(id: string, node: AgentNode): PaneRuntimeInfo {
    const r = this.runtime.get(id)
    return {
      paneId: id,
      name: node.name,
      role: node.role,
      status: node.status,
      exitCode: node.exitCode,
      lastOutputAt: r?.lastOutputAt ?? null,
      currentStep: r?.step.step,
    }
  }

  dispose(): void {
    if (this.timer) { clearTimeout(this.timer); this.timer = null }
  }
}
