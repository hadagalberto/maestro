// Wake event-driven (F4 §4.7): escreve UMA linha no PTY do orquestrador ao receber
// handoff/gate — sem polling. Escrever no PTY é "digitar": precisa ser 1 linha + '\r'
// (node-pty submete com CR). Wakes consecutivos ao mesmo terminal são serializados
// com um gap para não intercalar duas entregas no mesmo prompt.

export interface WakeWriterDeps {
  /** index.ts: ptyHost.write. */
  write: (terminalId: string, data: string) => void
  /** agentTree.get(id)?.status === 'running'. */
  isRunning: (terminalId: string) => boolean
  /** default 150 — serializa wakes consecutivos. */
  gapMs?: number
}

export class WakeWriter {
  private queues = new Map<string, string[]>()
  private timers = new Map<string, ReturnType<typeof setTimeout>>()
  private readonly gapMs: number

  constructor(private deps: WakeWriterDeps) {
    this.gapMs = deps.gapMs ?? 150
  }

  /** Sanitiza p/ 1 linha, sufixa '\r', enfileira por terminal. Pane morto → descarta (false). */
  wake(terminalId: string, message: string): boolean {
    if (!this.deps.isRunning(terminalId)) return false
    const line = message.replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim()
    const q = this.queues.get(terminalId) ?? []
    q.push(line)
    this.queues.set(terminalId, q)
    if (!this.timers.has(terminalId)) this.flush(terminalId)
    return true
  }

  private flush(terminalId: string): void {
    const q = this.queues.get(terminalId)
    if (!q || q.length === 0) { this.queues.delete(terminalId); this.timers.delete(terminalId); return }
    const line = q.shift()!
    // re-checa no momento da escrita: pane pode ter morrido enquanto enfileirado
    if (this.deps.isRunning(terminalId)) this.deps.write(terminalId, line + '\r')
    const t = setTimeout(() => { this.timers.delete(terminalId); this.flush(terminalId) }, this.gapMs)
    if (typeof (t as { unref?: () => void }).unref === 'function') (t as { unref: () => void }).unref()
    this.timers.set(terminalId, t)
  }

  dispose(): void {
    for (const t of this.timers.values()) clearTimeout(t)
    this.timers.clear()
    this.queues.clear()
  }
}
