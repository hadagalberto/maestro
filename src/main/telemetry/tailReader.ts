// F7 §4.4 — leitura incremental de JSONL por offset de bytes. Puro exceto fs.
// Erros de IO (ENOENT/EBUSY/EPERM) são engolidos — telemetria nunca lança (§6).
import { openSync, closeSync, fstatSync, readSync } from 'node:fs'

export class TailReader {
  private _offset: number
  private partial = ''
  private _truncated = false

  constructor(readonly file: string, startAtByte = 0) {
    this._offset = startAtByte
  }

  get offset(): number { return this._offset }
  /** true quando a última read() encontrou o arquivo menor que o offset (truncado/rotacionado). */
  get truncated(): boolean { return this._truncated }

  read(): string[] {
    this._truncated = false
    let fd: number
    try { fd = openSync(this.file, 'r') } catch { return [] }
    try {
      const stat = fstatSync(fd)
      if (stat.size < this._offset) {
        // truncado/rotacionado: reseta pro início e relê do zero neste mesmo ciclo.
        this._offset = 0
        this.partial = ''
        this._truncated = true
      }
      const toRead = stat.size - this._offset
      if (toRead <= 0) return []
      const buf = Buffer.alloc(toRead)
      const bytesRead = readSync(fd, buf, 0, toRead, this._offset)
      this._offset += bytesRead
      const text = this.partial + buf.toString('utf8', 0, bytesRead)
      const lines = text.split('\n')
      // última entrada pode estar sem \n final (linha parcial) — retém p/ o próximo read().
      this.partial = lines.pop() ?? ''
      return lines.map((l) => l.replace(/\r$/, '')).filter((l) => l.length > 0)
    } catch {
      return []
    } finally {
      try { closeSync(fd) } catch { /* ignore */ }
    }
  }
}
