import { randomBytes, timingSafeEqual } from 'node:crypto'

/** Resultado de resolveToken: base válida (ok) + identidade de pane (null se token puro). */
export interface TokenIdentity { ok: boolean; terminalId: string | null }

export class QueenAuth {
  constructor(public readonly token: string = randomBytes(24).toString('hex')) {}

  /**
   * F4 §4.1 — aceita token puro (`<base>`, identidade null: compat config manual/QueenPanel)
   * ou token por-pane (`<base>.<terminalId>`). O UUID do pane não contém `.`, então o split
   * é no PRIMEIRO `.`. Compara SEMPRE a parte base com timingSafeEqual.
   */
  resolveToken(header: string | undefined): TokenIdentity {
    if (!header || !header.startsWith('Bearer ')) return { ok: false, terminalId: null }
    const raw = header.slice('Bearer '.length)
    const dot = raw.indexOf('.')
    const base = dot >= 0 ? raw.slice(0, dot) : raw
    const rest = dot >= 0 ? raw.slice(dot + 1) : ''
    const terminalId = rest.length > 0 ? rest : null
    const provided = Buffer.from(base)
    const expected = Buffer.from(this.token)
    if (provided.length !== expected.length) return { ok: false, terminalId: null }
    const ok = timingSafeEqual(provided, expected)
    return { ok, terminalId: ok ? terminalId : null }
  }

  checkToken(header: string | undefined): boolean {
    return this.resolveToken(header).ok
  }

  hostAllowed(host: string | undefined, port: number): boolean {
    if (!host) return false
    return host === `127.0.0.1:${port}` || host === `localhost:${port}` || host === `[::1]:${port}`
  }

  originAllowed(origin: string | undefined): boolean {
    if (!origin) return true // non-browser clients omit Origin
    try {
      const u = new URL(origin)
      return u.hostname === '127.0.0.1' || u.hostname === 'localhost' || u.hostname === '[::1]'
    } catch { return false }
  }
}
