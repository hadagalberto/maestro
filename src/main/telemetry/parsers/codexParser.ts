// F7 §4.6 — parser tolerante do rollout JSONL do codex. Nunca lança.
export type CodexLine =
  | { kind: 'meta'; cwd: string; sessionId: string }
  | { kind: 'tokens'; in_: number; cachedIn: number; cacheWrite: number; out: number }
  | null

interface RawLine {
  type?: unknown
  payload?: {
    type?: unknown
    cwd?: unknown
    session_id?: unknown
    info?: { total_token_usage?: unknown }
  }
}

interface RawTotalUsage {
  input_tokens?: unknown
  cached_input_tokens?: unknown
  cache_write_input_tokens?: unknown
  output_tokens?: unknown
}

function num(v: unknown): number { return typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 ? v : 0 }

export function parseCodexLine(line: string): CodexLine {
  let raw: RawLine
  try { raw = JSON.parse(line) as RawLine } catch { return null }
  if (!raw || typeof raw !== 'object') return null

  if (raw.type === 'session_meta') {
    const cwd = raw.payload?.cwd
    const sessionId = raw.payload?.session_id
    if (typeof cwd !== 'string' || typeof sessionId !== 'string') return null
    return { kind: 'meta', cwd, sessionId }
  }

  if (raw.type === 'event_msg' && raw.payload?.type === 'token_count') {
    const usage = raw.payload.info?.total_token_usage as RawTotalUsage | undefined
    if (!usage || typeof usage !== 'object') return null
    return {
      kind: 'tokens',
      in_: num(usage.input_tokens),
      cachedIn: num(usage.cached_input_tokens),
      cacheWrite: num(usage.cache_write_input_tokens),
      out: num(usage.output_tokens),
    }
  }

  return null
}
