import { mkdirSync, readFileSync, writeFileSync, rmSync, readdirSync, renameSync } from 'node:fs'
import { join } from 'node:path'

// O id vem do renderer: whitelist estrita elimina path traversal por construção.
const ID_RE = /^[A-Za-z0-9-]{1,64}$/

// Scrollback é best-effort: qualquer erro de IO é engolido (console.error) —
// nunca derruba IPC nem impede o spawn de um pane.
export class ScrollbackStore {
  constructor(private dir: string, private maxChars = 1_000_000) {}

  private file(id: string): string { return join(this.dir, `${id}.txt`) }

  save(id: string, data: string): void {
    if (!ID_RE.test(id)) return
    try {
      mkdirSync(this.dir, { recursive: true })
      // write atômico (tmp+rename): se o app morrer no meio do write, o arquivo
      // final nunca fica truncado. truncar pelo TAIL: o começo do buffer é o descartável
      const tmp = this.file(`${id}.tmp`)
      writeFileSync(tmp, data.slice(-this.maxChars), 'utf8')
      renameSync(tmp, this.file(id))
    } catch (e) { console.error('[scrollback] save', e) }
  }

  load(id: string): string | null {
    if (!ID_RE.test(id)) return null
    try { return readFileSync(this.file(id), 'utf8') } catch { return null }
  }

  delete(id: string): void {
    if (!ID_RE.test(id)) return
    try { rmSync(this.file(id), { force: true }) } catch (e) { console.error('[scrollback] delete', e) }
  }

  // Só no boot: remove arquivos de panes que não existem mais na config
  // (durante a sessão, panes fechados são apagados via pty:kill).
  prune(keepIds: string[]): void {
    try {
      const keep = new Set(keepIds.map((id) => `${id}.txt`))
      for (const f of readdirSync(this.dir)) {
        if (f.endsWith('.txt') && !keep.has(f)) rmSync(join(this.dir, f), { force: true })
      }
    } catch { /* diretório ausente: nada a fazer */ }
  }
}
