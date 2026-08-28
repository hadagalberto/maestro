// Estado vivo do squad: invocações, auto-close pós-handoff, e anti-travamento:
// - exit do worker SEM handoff → avisa orquestrador
// - worker sem output por idleMs após spawn → avisa (welcome/paste preso)
// - watchdog total sem handoff → avisa (missão não pode ficar eternamente "esperando")

export interface Invocation {
  workerId: string
  orchestratorId: string
  missionId: string | null
  agentName: string
  invokedAt: number
  /** true após handoff_submit aceito — exit posterior não é "sem entrega". */
  handoffDone?: boolean
}

export type StallReason = 'no-output' | 'no-handoff-timeout' | 'exit-without-handoff'

export interface SquadRuntimeDeps {
  kill: (terminalId: string) => Promise<void>
  /** default 30_000 — fecha pane após handoff aceito. */
  closeDelayMs?: number
  /** default 50_000 — sem nenhum output do worker desde o spawn. */
  idleMs?: number
  /** default 12 * 60_000 — sem handoff desde o spawn. */
  watchdogMs?: number
  /** orquestrador deve reagir (wake). */
  onStall?: (inv: Invocation, reason: StallReason) => void
}

export class SquadRuntime {
  private invocations = new Map<string, Invocation>()
  private closeTimers = new Map<string, ReturnType<typeof setTimeout>>()
  private idleTimers = new Map<string, ReturnType<typeof setTimeout>>()
  private watchTimers = new Map<string, ReturnType<typeof setTimeout>>()
  private readonly _closeDelayMs: number
  private readonly idleMs: number
  private readonly watchdogMs: number
  onWorkerClosed?: (inv: Invocation) => void

  constructor(private deps: SquadRuntimeDeps) {
    this._closeDelayMs = deps.closeDelayMs ?? 30_000
    this.idleMs = deps.idleMs ?? 50_000
    this.watchdogMs = deps.watchdogMs ?? 12 * 60_000
  }

  get closeDelayMs(): number { return this._closeDelayMs }

  registerInvocation(inv: Invocation): void {
    this.clearWatchers(inv.workerId)
    this.invocations.set(inv.workerId, { ...inv, handoffDone: false })
    // Sem output logo após spawn = Claude preso no welcome / paste não processado
    const idle = setTimeout(() => {
      this.idleTimers.delete(inv.workerId)
      const cur = this.invocations.get(inv.workerId)
      if (!cur || cur.handoffDone) return
      this.deps.onStall?.(cur, 'no-output')
    }, this.idleMs)
    this.unref(idle)
    this.idleTimers.set(inv.workerId, idle)

    const watch = setTimeout(() => {
      this.watchTimers.delete(inv.workerId)
      const cur = this.invocations.get(inv.workerId)
      if (!cur || cur.handoffDone) return
      this.deps.onStall?.(cur, 'no-handoff-timeout')
    }, this.watchdogMs)
    this.unref(watch)
    this.watchTimers.set(inv.workerId, watch)
  }

  /** Qualquer output do worker cancela o idle "preso no welcome". */
  noteOutput(workerId: string): void {
    const t = this.idleTimers.get(workerId)
    if (!t) return
    clearTimeout(t)
    this.idleTimers.delete(workerId)
  }

  /** handoff_submit aceito — não tratar exit posterior como falha de entrega. */
  markHandoffDone(workerId: string): void {
    const inv = this.invocations.get(workerId)
    if (inv) inv.handoffDone = true
    this.clearWatchers(workerId)
  }

  invocationOf(workerId: string): Invocation | null {
    return this.invocations.get(workerId) ?? null
  }

  /** Pane do worker saiu. Se não houve handoff, notifica orquestrador. */
  notifyExit(workerId: string): void {
    const inv = this.invocations.get(workerId)
    this.clearWatchers(workerId)
    this.cancelClose(workerId)
    if (!inv) return
    if (!inv.handoffDone) this.deps.onStall?.(inv, 'exit-without-handoff')
    this.invocations.delete(workerId)
  }

  scheduleClose(workerId: string): void {
    if (this.closeTimers.has(workerId)) return
    const t = setTimeout(() => {
      this.closeTimers.delete(workerId)
      void Promise.resolve(this.deps.kill(workerId)).catch(() => { /* pane já fechado */ })
      const inv = this.invocations.get(workerId)
      if (inv) this.onWorkerClosed?.(inv)
    }, this._closeDelayMs)
    this.unref(t)
    this.closeTimers.set(workerId, t)
  }

  cancelClose(workerId: string): void {
    const t = this.closeTimers.get(workerId)
    if (t) { clearTimeout(t); this.closeTimers.delete(workerId) }
  }

  private clearWatchers(workerId: string): void {
    const idle = this.idleTimers.get(workerId)
    if (idle) { clearTimeout(idle); this.idleTimers.delete(workerId) }
    const watch = this.watchTimers.get(workerId)
    if (watch) { clearTimeout(watch); this.watchTimers.delete(workerId) }
  }

  private unref(t: ReturnType<typeof setTimeout>): void {
    if (typeof (t as { unref?: () => void }).unref === 'function') (t as { unref: () => void }).unref()
  }

  dispose(): void {
    for (const t of this.closeTimers.values()) clearTimeout(t)
    for (const t of this.idleTimers.values()) clearTimeout(t)
    for (const t of this.watchTimers.values()) clearTimeout(t)
    this.closeTimers.clear()
    this.idleTimers.clear()
    this.watchTimers.clear()
    this.invocations.clear()
  }
}
