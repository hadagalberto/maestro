// F7 §4.5 — parser tolerante do JSONL do Claude Code. Nunca lança; formato é hostil (Apêndice).
export interface RawUsage {
  input_tokens: number
  output_tokens: number
  cache_creation_input_tokens?: number
  cache_read_input_tokens?: number
}

export interface ClaudeEntry { msgId: string; model: string; usage: RawUsage }

export interface RawUsageTotals { tokensIn: number; tokensOut: number; cacheRead: number; cacheWrite: number }

interface RawLine {
  type?: unknown
  message?: { id?: unknown; model?: unknown; usage?: unknown }
  isApiErrorMessage?: unknown
}

function isUsage(u: unknown): u is RawUsage {
  if (!u || typeof u !== 'object') return false
  const r = u as Record<string, unknown>
  const validCount = (n: unknown) => Number.isSafeInteger(n) && (n as number) >= 0
  return validCount(r.input_tokens) && validCount(r.output_tokens) &&
    (r.cache_creation_input_tokens === undefined || validCount(r.cache_creation_input_tokens)) &&
    (r.cache_read_input_tokens === undefined || validCount(r.cache_read_input_tokens))
}

// null para qualquer linha que não seja assistant+usage válida (nunca lança): filtra
// model === '<synthetic>', isApiErrorMessage, JSON inválido, shape inesperado.
export function parseClaudeLine(line: string): ClaudeEntry | null {
  let raw: RawLine
  try { raw = JSON.parse(line) as RawLine } catch { return null }
  if (!raw || typeof raw !== 'object') return null
  if (raw.type !== 'assistant') return null
  if (raw.isApiErrorMessage) return null
  const msg = raw.message
  if (!msg || typeof msg !== 'object') return null
  const msgId = msg.id
  const model = msg.model
  if (typeof msgId !== 'string' || typeof model !== 'string') return null
  if (model === '<synthetic>') return null
  if (!isUsage(msg.usage)) return null
  return { msgId, model, usage: msg.usage }
}

const MAX_IDS = 5_000

export class ClaudeAccumulator {
  private byId = new Map<string, { model: string; usage: RawUsage }>()
  // "fold" fixo — acumula ids expirados quando o Map excede o cap, sem perder o total.
  private frozen: RawUsageTotals = { tokensIn: 0, tokensOut: 0, cacheRead: 0, cacheWrite: 0 }
  private frozenPerModel = new Map<string, RawUsageTotals>()

  add(e: ClaudeEntry): void {
    // Map por id, última ocorrência vence — cobre usage repetida e progressiva do streaming.
    this.byId.set(e.msgId, { model: e.model, usage: e.usage })
    if (this.byId.size > MAX_IDS) {
      const oldestId = this.byId.keys().next().value
      if (oldestId !== undefined) {
        const old = this.byId.get(oldestId)
        this.byId.delete(oldestId)
        if (old) this.foldOne(old.model, old.usage)
      }
    }
  }

  private foldOne(model: string, u: RawUsage): void {
    const cacheRead = u.cache_read_input_tokens ?? 0
    const cacheWrite = u.cache_creation_input_tokens ?? 0
    this.frozen.tokensIn += u.input_tokens
    this.frozen.tokensOut += u.output_tokens
    this.frozen.cacheRead += cacheRead
    this.frozen.cacheWrite += cacheWrite
    const cur = this.frozenPerModel.get(model) ?? { tokensIn: 0, tokensOut: 0, cacheRead: 0, cacheWrite: 0 }
    cur.tokensIn += u.input_tokens
    cur.tokensOut += u.output_tokens
    cur.cacheRead += cacheRead
    cur.cacheWrite += cacheWrite
    this.frozenPerModel.set(model, cur)
  }

  totals(): { perModel: Map<string, RawUsageTotals>; tokensIn: number; tokensOut: number; cacheRead: number; cacheWrite: number } {
    const perModel = new Map([...this.frozenPerModel].map(([model, totals]) => [model, { ...totals }]))
    let tokensIn = this.frozen.tokensIn
    let tokensOut = this.frozen.tokensOut
    let cacheRead = this.frozen.cacheRead
    let cacheWrite = this.frozen.cacheWrite
    for (const { model, usage: u } of this.byId.values()) {
      const cr = u.cache_read_input_tokens ?? 0
      const cw = u.cache_creation_input_tokens ?? 0
      tokensIn += u.input_tokens
      tokensOut += u.output_tokens
      cacheRead += cr
      cacheWrite += cw
      const cur = perModel.get(model) ?? { tokensIn: 0, tokensOut: 0, cacheRead: 0, cacheWrite: 0 }
      cur.tokensIn += u.input_tokens
      cur.tokensOut += u.output_tokens
      cur.cacheRead += cr
      cur.cacheWrite += cw
      perModel.set(model, cur)
    }
    return { perModel, tokensIn, tokensOut, cacheRead, cacheWrite }
  }
}
