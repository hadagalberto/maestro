// Estado vivo do squad (memória): invocações + timers de auto-fechamento de workers +
// hook de custo para o F7. O que precisa durar mora no HandoffStore/MissionStore.

export interface Invocation {
  workerId: string
  orchestratorId: string
  missionId: string | null
  agentName: string
  invokedAt: number
}

export interface SquadRuntimeDeps {
  /** index.ts: bridge.request('terminals.kill', { id }). */
  kill: (terminalId: string) => Promise<void>
  now?: () => number
  /** default 30_000 — decisão provisória: constante, sem setting. */
  closeDelayMs?: number
}

export class SquadRuntime {
  private invocations = new Map<string, Invocation>()
  private timers = new Map<string, ReturnType<typeof setTimeout>>()
  private readonly _closeDelayMs: number
  /** hook F7 (agregação de custo) — noop em F4. */
  onWorkerClosed?: (inv: Invocation) => void

  constructor(private deps: SquadRuntimeDeps) {
    this._closeDelayMs = deps.closeDelayMs ?? 30_000
  }

  get closeDelayMs(): number { return this._closeDelayMs }

  registerInvocation(inv: Invocation): void { this.invocations.set(inv.workerId, inv) }

  /** Resolve o orquestrador (e a missão) de um worker. */
  invocationOf(workerId: string): Invocation | null { return this.invocations.get(workerId) ?? null }

  /** Timer closeDelayMs → deps.kill. Idempotente (timer duplicado é ignorado). */
  scheduleClose(workerId: string): void {
    if (this.timers.has(workerId)) return
    const t = setTimeout(() => {
      this.timers.delete(workerId)
      void Promise.resolve(this.deps.kill(workerId)).catch(() => { /* pane já fechado: no-op */ })
      const inv = this.invocations.get(workerId)
      if (inv) this.onWorkerClosed?.(inv)
    }, this._closeDelayMs)
    // não segura o event loop no quit
    if (typeof (t as { unref?: () => void }).unref === 'function') (t as { unref: () => void }).unref()
    this.timers.set(workerId, t)
  }

  /** keepPane / pane já fechado / usuário segurou. */
  cancelClose(workerId: string): void {
    const t = this.timers.get(workerId)
    if (t) { clearTimeout(t); this.timers.delete(workerId) }
  }

  /** clearTimeout de todos (before-quit). */
  dispose(): void {
    for (const t of this.timers.values()) clearTimeout(t)
    this.timers.clear()
  }
}
