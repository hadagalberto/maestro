import { randomBytes, timingSafeEqual } from 'node:crypto'

/** Resultado de resolveToken: base válida (ok) + identidade de pane (null se token puro). */
export interface TokenIdentity { ok: boolean; terminalId: string | null }

export class QueenAuth {
  private readonly panes = new Map<string, string>()

  constructor(public readonly token: string = randomBytes(24).toString('hex')) {}

  issuePaneToken(terminalId: string): string {
    const token = randomBytes(24).toString('hex')
    this.panes.set(terminalId, token)
    return `${token}.${terminalId}`
  }

  revokePaneToken(terminalId: string): void { this.panes.delete(terminalId) }

  resolveToken(header: string | undefined): TokenIdentity {
    if (!header || !header.startsWith('Bearer ')) return { ok: false, terminalId: null }
    const raw = header.slice('Bearer '.length)
    const dot = raw.indexOf('.')
    const base = dot >= 0 ? raw.slice(0, dot) : raw
    const terminalId = dot >= 0 ? raw.slice(dot + 1) : null
    const secret = terminalId === null ? this.token : this.panes.get(terminalId)
    if (!secret) return { ok: false, terminalId: null }
    const provided = Buffer.from(base)
    const expected = Buffer.from(secret)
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
