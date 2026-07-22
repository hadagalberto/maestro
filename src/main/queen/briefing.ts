// BriefingInjector (F4 §4.8): injeta briefing/intake num pane recém-spawnado quando a
// CLI está pronta. Heurística: primeiro output + `quietMs` de silêncio = CLI pronta;
// fallback `maxWaitMs` injeta mesmo sem a heurística. Briefing multi-linha vai por
// bracketed paste (\x1b[200~…\x1b[201~) para preservar quebras em CLIs readline-capazes,
// seguido de '\r' para submeter.

export interface BriefingInjectorDeps {
  write: (terminalId: string, data: string) => void
  /** default 1200 — silêncio após o primeiro output = CLI pronta. */
  quietMs?: number
  /** default 8000 — fallback: injeta mesmo sem a heurística de silêncio. */
  maxWaitMs?: number
}

interface Pending {
  briefing: string
  quietTimer: ReturnType<typeof setTimeout> | null
  maxTimer: ReturnType<typeof setTimeout>
  injected: boolean
}

export class BriefingInjector {
  private pending = new Map<string, Pending>()
  private readonly quietMs: number
  private readonly maxWaitMs: number

  constructor(private deps: BriefingInjectorDeps) {
    this.quietMs = deps.quietMs ?? 1200
    this.maxWaitMs = deps.maxWaitMs ?? 8000
  }

  /** Alimentado pelo tap onData do PtyHostBridge. Reinicia a janela de silêncio. */
  noteData(terminalId: string): void {
    const p = this.pending.get(terminalId)
    if (!p || p.injected) return
    if (p.quietTimer) clearTimeout(p.quietTimer)
    p.quietTimer = setTimeout(() => this.doInject(terminalId), this.quietMs)
    this.unref(p.quietTimer)
  }

  /** Registra o briefing e arma o fallback maxWait. */
  inject(terminalId: string, briefing: string): void {
    this.clear(terminalId)
    const maxTimer = setTimeout(() => this.doInject(terminalId), this.maxWaitMs)
    this.unref(maxTimer)
    this.pending.set(terminalId, { briefing, quietTimer: null, maxTimer, injected: false })
  }

  private doInject(terminalId: string): void {
    const p = this.pending.get(terminalId)
    if (!p || p.injected) return
    p.injected = true
    if (p.quietTimer) clearTimeout(p.quietTimer)
    clearTimeout(p.maxTimer)
    this.pending.delete(terminalId)
    this.deps.write(terminalId, `\x1b[200~${p.briefing}\x1b[201~\r`)
  }

  private clear(terminalId: string): void {
    const p = this.pending.get(terminalId)
    if (!p) return
    if (p.quietTimer) clearTimeout(p.quietTimer)
    clearTimeout(p.maxTimer)
    this.pending.delete(terminalId)
  }

  private unref(t: ReturnType<typeof setTimeout>): void {
    if (typeof (t as { unref?: () => void }).unref === 'function') (t as { unref: () => void }).unref()
  }

  dispose(): void {
    for (const id of [...this.pending.keys()]) this.clear(id)
  }
}
