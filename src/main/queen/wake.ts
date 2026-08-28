// Wake event-driven (F4 §4.7): entrega mensagem no PTY do orquestrador quando um
// handoff/gate chega. Escrever no PTY = digitar + CR.
//
// Problema clássico: o orquestrador fica "Brewed… / thinking" após "vou esperar o
// handoff". Se o wake for injetado no meio do turno, o Claude engole o texto e NÃO
// retoma o loop — missão parece "parada".
//
// Solução: esperar silêncio no PTY-alvo (quietMs) antes de injetar; forçar no máximo
// maxWaitMs. Vários wakes no mesmo pane são enfileirados e serializados com gapMs.

export interface WakeWriterDeps {
  /** index.ts: ptyHost.write. */
  write: (terminalId: string, data: string) => void
  /** agentTree.get(id)?.status === 'running'. */
  isRunning: (terminalId: string) => boolean
  /** default 150 — entre duas entregas consecutivas ao mesmo pane. */
  gapMs?: number
  /** default 900 — silêncio no PTY do orquestrador antes de injetar. */
  quietMs?: number
  /** default 12_000 — força entrega mesmo se o orquestrador continuar gerando output. */
  maxWaitMs?: number
}

interface Pending {
  lines: string[]
  quietTimer: ReturnType<typeof setTimeout> | null
  maxTimer: ReturnType<typeof setTimeout> | null
  /** true enquanto um flush com gap está em andamento */
  flushing: boolean
}

export class WakeWriter {
  private pending = new Map<string, Pending>()
  private readonly gapMs: number
  private readonly quietMs: number
  private readonly maxWaitMs: number

  constructor(private deps: WakeWriterDeps) {
    this.gapMs = deps.gapMs ?? 150
    this.quietMs = deps.quietMs ?? 900
    this.maxWaitMs = deps.maxWaitMs ?? 12_000
  }

  /**
   * Enfileira wake. Só entrega após quietMs sem output no terminal-alvo (ou maxWaitMs).
   * Pane morto → false e descarta.
   */
  wake(terminalId: string, message: string): boolean {
    if (!this.deps.isRunning(terminalId)) return false
    const line = message.replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim()
    if (!line) return false

    let p = this.pending.get(terminalId)
    if (!p) {
      p = { lines: [], quietTimer: null, maxTimer: null, flushing: false }
      this.pending.set(terminalId, p)
    }
    p.lines.push(line)
    this.armQuiet(terminalId)
    if (!p.maxTimer) {
      p.maxTimer = setTimeout(() => this.forceFlush(terminalId), this.maxWaitMs)
      this.unref(p.maxTimer)
    }
    return true
  }

  /**
   * Alimentado pelo tap onData do PTY. Enquanto o orquestrador gera output (thinking/
   * brewing), reinicia a janela de silêncio — o wake só sai quando ele “solta” o prompt.
   */
  noteData(terminalId: string): void {
    const p = this.pending.get(terminalId)
    if (!p || p.lines.length === 0 || p.flushing) return
    this.armQuiet(terminalId)
  }

  private armQuiet(terminalId: string): void {
    const p = this.pending.get(terminalId)
    if (!p || p.flushing) return
    if (p.quietTimer) clearTimeout(p.quietTimer)
    p.quietTimer = setTimeout(() => this.forceFlush(terminalId), this.quietMs)
    this.unref(p.quietTimer)
  }

  private forceFlush(terminalId: string): void {
    const p = this.pending.get(terminalId)
    if (!p || p.lines.length === 0) {
      this.clearTimers(terminalId)
      return
    }
    if (p.quietTimer) { clearTimeout(p.quietTimer); p.quietTimer = null }
    if (p.maxTimer) { clearTimeout(p.maxTimer); p.maxTimer = null }
    if (p.flushing) return
    p.flushing = true
    this.flushNext(terminalId)
  }

  private flushNext(terminalId: string): void {
    const p = this.pending.get(terminalId)
    if (!p) return
    if (p.lines.length === 0) {
      p.flushing = false
      this.pending.delete(terminalId)
      return
    }
    if (!this.deps.isRunning(terminalId)) {
      p.lines = []
      p.flushing = false
      this.pending.delete(terminalId)
      return
    }
    const line = p.lines.shift()!
    // Bracketed paste + CR: Claude Code trata como submissão de prompt de forma mais
    // confiável do que digitar cru no meio de um readline (evita “texto no buffer sem Enter”).
    this.deps.write(terminalId, `\x1b[200~${line}\x1b[201~\r`)
    if (p.lines.length === 0) {
      p.flushing = false
      this.pending.delete(terminalId)
      return
    }
    const t = setTimeout(() => this.flushNext(terminalId), this.gapMs)
    this.unref(t)
  }

  private clearTimers(terminalId: string): void {
    const p = this.pending.get(terminalId)
    if (!p) return
    if (p.quietTimer) clearTimeout(p.quietTimer)
    if (p.maxTimer) clearTimeout(p.maxTimer)
    p.quietTimer = null
    p.maxTimer = null
  }

  private unref(t: ReturnType<typeof setTimeout>): void {
    if (typeof (t as { unref?: () => void }).unref === 'function') (t as { unref: () => void }).unref()
  }

  dispose(): void {
    for (const [id, p] of this.pending) {
      if (p.quietTimer) clearTimeout(p.quietTimer)
      if (p.maxTimer) clearTimeout(p.maxTimer)
      this.pending.delete(id)
    }
  }
}
