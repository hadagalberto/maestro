// F7 §4.4 — leitura incremental de JSONL por offset de bytes. Puro exceto fs.
// Erros de IO (ENOENT/EBUSY/EPERM) são engolidos — telemetria nunca lança (§6).
import { constants, openSync, closeSync, fstatSync, readSync } from 'node:fs'
import { StringDecoder } from 'node:string_decoder'

const READ_BYTES = 1024 * 1024
const MAX_LINE_CHARS = 8 * 1024 * 1024

export class TailReader {
  private _offset: number
  private partial = ''
  private readonly decoder = new StringDecoder('utf8')
  private discardingLine = false
  private identity: { dev: bigint; ino: bigint } | undefined
  private _truncated = false

  constructor(readonly file: string, startAtByte = 0) {
    this._offset = startAtByte
  }

  get offset(): number { return this._offset }
  /** true quando a última read() encontrou o arquivo truncado ou substituído. */
  get truncated(): boolean { return this._truncated }

  read(): string[] {
    this._truncated = false
    let fd: number
    try { fd = openSync(this.file, constants.O_RDONLY | (constants.O_NONBLOCK ?? 0)) } catch { return [] }
    try {
      const stat = fstatSync(fd, { bigint: true })
      if (!stat.isFile()) return []
      const replaced = this.identity && (stat.dev !== this.identity.dev || stat.ino !== this.identity.ino)
      this.identity = { dev: stat.dev, ino: stat.ino }
      if (replaced || stat.size < this._offset) {
        // truncado/rotacionado: reseta pro início e relê do zero neste mesmo ciclo.
        this._offset = 0
        this.partial = ''
        this.decoder.end()
        this.discardingLine = false
        this._truncated = true
      }
      const toRead = Math.min(READ_BYTES, Number(stat.size) - this._offset)
      if (toRead <= 0) return []
      const buf = Buffer.alloc(toRead)
      const bytesRead = readSync(fd, buf, 0, toRead, this._offset)
      this._offset += bytesRead
      const text = this.decoder.write(buf.subarray(0, bytesRead))
      const lines: string[] = []
      let start = 0
      let end: number
      while ((end = text.indexOf('\n', start)) !== -1) {
        if (!this.discardingLine && this.partial.length + end - start <= MAX_LINE_CHARS) {
          const line = (this.partial + text.slice(start, end)).replace(/\r$/, '')
          if (line) lines.push(line)
        }
        this.partial = ''
        this.discardingLine = false
        start = end + 1
      }
      if (!this.discardingLine) {
        if (this.partial.length + text.length - start <= MAX_LINE_CHARS) this.partial += text.slice(start)
        else { this.partial = ''; this.discardingLine = true }
      }
      return lines
    } catch {
      return []
    } finally {
      try { closeSync(fd) } catch { /* ignore */ }
    }
  }
}
