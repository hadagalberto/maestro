// BriefingInjector (F4 §4.8): injeta briefing quando a CLI está pronta.
//
// Claude Code: welcome + "Pasted text #N +X lines" se colarmos cedo ou demais linhas.
// Estratégia:
// 1) preferir arquivo em .maestro/briefings + prompt CURTO (poucas linhas);
// 2) esperar quietMs após output (welcome terminar) antes de colar;
// 3) se após o inject o worker ficar mudo (nudgeMs), reenviar um Enter/nudge curto
//    para destravar paste pendente.

import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

export interface BriefingInjectorDeps {
  write: (terminalId: string, data: string) => void
  /** default 2200 — silêncio após output = welcome/TUI estável (Claude Code). */
  quietMs?: number
  /** default 16_000 — injeta mesmo se o silêncio nunca estabilizar. */
  maxWaitMs?: number
  /** default 4500 — se sem output após inject, reenvia nudge + CR. */
  nudgeMs?: number
}

interface Pending {
  paste: string
  /** mensagem curta de re-disparo se o paste ficar “Pasted text #1” sem processar */
  nudge: string
  quietTimer: ReturnType<typeof setTimeout> | null
  maxTimer: ReturnType<typeof setTimeout> | null
  nudgeTimer: ReturnType<typeof setTimeout> | null
  injected: boolean
  sawOutput: boolean
}

/** Acima disso + cwd → arquivo + prompt curto (evita "Pasted text #1 +40 lines"). */
export const BRIEFING_INLINE_MAX = 160

export interface PrepareBriefingOpts {
  cwd?: string | null
  /** 'orchestrator' | 'worker' — muda o texto do prompt curto */
  role?: 'orchestrator' | 'worker'
}

/**
 * Monta o texto a colar no PTY. Com cwd e texto > INLINE_MAX: grava arquivo e devolve
 * prompt curto colorido (ANSI).
 */
export function prepareBriefingPayload(
  briefing: string,
  opts?: PrepareBriefingOpts,
): { paste: string; nudge: string; filePath?: string } {
  const text = briefing.replace(/\r\n/g, '\n').trim()
  if (!text) return { paste: '', nudge: '' }

  const cwd = opts?.cwd?.trim() || null
  const asWorker = opts?.role === 'worker'

  if (cwd && text.length > BRIEFING_INLINE_MAX) {
    const dir = join(cwd, '.maestro', 'briefings')
    mkdirSync(dir, { recursive: true })
    const name = `briefing-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}.md`
    const filePath = join(dir, name)
    writeFileSync(filePath, `${text}\n`, 'utf8')
    const rel = join('.maestro', 'briefings', name).replace(/\\/g, '/')

    if (asWorker) {
      const paste = [
        '\x1b[1;36m[Maestro]\x1b[0m \x1b[33mtarefa\x1b[0m',
        `Leia e execute o briefing: \x1b[1;32m${rel}\x1b[0m`,
        'Ao terminar: \x1b[1;35mhandoff_submit\x1b[0m (status/summary/artifacts). Não espere o humano.',
      ].join('\n')
      const nudge =
        `Processe o briefing em ${rel} AGORA e comece a trabalhar. Se o paste ficou pendente, execute. No fim: handoff_submit.`
      return { paste, nudge, filePath }
    }

    const paste = [
      '\x1b[1;36m[Maestro]\x1b[0m \x1b[33mmissão\x1b[0m',
      'Você é o \x1b[1;35morquestrador\x1b[0m. \x1b[2mSó delegue via agent_invoke — não implemente.\x1b[0m',
      `Briefing: \x1b[1;32m${rel}\x1b[0m — leia e orquestre. Após CADA handoff, continue (não fique brewing esperando).`,
    ].join('\n')
    const nudge =
      `Leia ${rel} e continue a orquestração AGORA (task_create / agent_invoke). Não espere o humano se houver trabalho pendente.`
    return { paste, nudge, filePath }
  }

  const paste = [
    '\x1b[1;36m[Maestro]\x1b[0m \x1b[33mbriefing\x1b[0m',
    '',
    text,
  ].join('\n')
  const nudge = 'Execute o briefing acima AGORA. Não espere o humano.'
  return { paste, nudge }
}

function submit(write: (id: string, data: string) => void, terminalId: string, text: string): void {
  // CR final; paste curto evita o UI "Pasted text #N" do Claude Code em pastes longos.
  write(terminalId, `\x1b[200~${text}\x1b[201~\r`)
}

export class BriefingInjector {
  private pending = new Map<string, Pending>()
  private readonly quietMs: number
  private readonly maxWaitMs: number
  private readonly nudgeMs: number

  constructor(private deps: BriefingInjectorDeps) {
    this.quietMs = deps.quietMs ?? 2200
    this.maxWaitMs = deps.maxWaitMs ?? 16_000
    this.nudgeMs = deps.nudgeMs ?? 4500
  }

  /** Output do PTY: reinicia quiet pré-inject; cancela nudge se o worker já está ativo. */
  noteData(terminalId: string): void {
    const p = this.pending.get(terminalId)
    if (!p) return
    if (!p.injected) {
      p.sawOutput = true
      if (p.quietTimer) clearTimeout(p.quietTimer)
      p.quietTimer = setTimeout(() => this.doInject(terminalId), this.quietMs)
      this.unref(p.quietTimer)
      return
    }
    // já injetou e há output → worker engajou; cancela nudge
    if (p.nudgeTimer) {
      clearTimeout(p.nudgeTimer)
      p.nudgeTimer = null
      this.pending.delete(terminalId)
    }
  }

  /**
   * Agenda inject. `opts.role: 'worker'` no agent_invoke; default orquestrador.
   */
  inject(terminalId: string, briefing: string, opts?: PrepareBriefingOpts): void {
    this.clear(terminalId)
    const prepared = prepareBriefingPayload(briefing, opts)
    if (!prepared.paste) return
    const maxTimer = setTimeout(() => this.doInject(terminalId), this.maxWaitMs)
    this.unref(maxTimer)
    this.pending.set(terminalId, {
      paste: prepared.paste,
      nudge: prepared.nudge,
      quietTimer: null,
      maxTimer,
      nudgeTimer: null,
      injected: false,
      sawOutput: false,
    })
  }

  private doInject(terminalId: string): void {
    const p = this.pending.get(terminalId)
    if (!p || p.injected) return
    p.injected = true
    if (p.quietTimer) { clearTimeout(p.quietTimer); p.quietTimer = null }
    if (p.maxTimer) { clearTimeout(p.maxTimer); p.maxTimer = null }
    submit(this.deps.write, terminalId, p.paste)
    // Se o Claude ficar no "Pasted text #1" sem gerar output, re-dispara.
    if (p.nudge) {
      p.nudgeTimer = setTimeout(() => this.doNudge(terminalId), this.nudgeMs)
      this.unref(p.nudgeTimer)
    } else {
      this.pending.delete(terminalId)
    }
  }

  private doNudge(terminalId: string): void {
    const p = this.pending.get(terminalId)
    if (!p) return
    if (!p.nudge) { this.clear(terminalId); return }
    // segundo CR solto às vezes libera paste pendente; depois o nudge textual
    this.deps.write(terminalId, '\r')
    p.nudgeTimer = setTimeout(() => {
      this.pending.delete(terminalId)
      submit(this.deps.write, terminalId, p.nudge)
    }, 200)
    this.unref(p.nudgeTimer)
  }

  private clear(terminalId: string): void {
    const p = this.pending.get(terminalId)
    if (!p) return
    if (p.quietTimer) clearTimeout(p.quietTimer)
    if (p.maxTimer) clearTimeout(p.maxTimer)
    if (p.nudgeTimer) clearTimeout(p.nudgeTimer)
    this.pending.delete(terminalId)
  }

  private unref(t: ReturnType<typeof setTimeout>): void {
    if (typeof (t as { unref?: () => void }).unref === 'function') (t as { unref: () => void }).unref()
  }

  dispose(): void {
    for (const id of [...this.pending.keys()]) this.clear(id)
  }
}
