// F7 §4.8 — decide a qual arquivo de sessão um pane pertence. Máquina de estados pura
// por pane (nenhum fs aqui — candidatos já vêm resolvidos pelo TelemetryService).
export interface Candidate { file: string; mtimeMs: number; sizeBytes: number }
export interface MatcherState { hits: Record<string, number>; lastSize: Record<string, number> }

export const EMPTY_MATCHER_STATE: MatcherState = { hits: {}, lastSize: {} }

// Janela de correlação = 2 × POLL_MS (default do TelemetryService, §4.10). Componente puro
// não recebe pollMs — constante local documentada (decisão provisória, mesmo espírito da spec).
const CORRELATION_WINDOW_MS = 4_000

// Desvio da assinatura literal da spec §4.8: adicionamos `spawnedAt` (necessário para o
// tie-break "mtimeMs mais próximo do spawn" descrito no texto da regra, mas ausente dos
// parâmetros declarados ali — provável lacuna do design doc). Ver `desvios` do run F7.
export function updateMatcher(
  state: MatcherState,
  candidates: Candidate[],       // arquivos elegíveis no diretório do CLI (já filtrados por dir/mtime/claim pelo caller)
  paneOutputAt: number | null,   // timestamp do último output do pane (tap onData)
  now: number,
  claimed: ReadonlySet<string>,  // arquivos já vinculados a OUTROS panes (exclusão)
  spawnedAt: number,
): { state: MatcherState; bound: string | null } {
  const paneActive = paneOutputAt != null && (now - paneOutputAt) <= CORRELATION_WINDOW_MS
  const hits: Record<string, number> = { ...state.hits }
  const lastSize: Record<string, number> = { ...state.lastSize }

  for (const c of candidates) {
    if (claimed.has(c.file)) continue
    const prev = lastSize[c.file]
    const grew = prev !== undefined && c.sizeBytes > prev
    lastSize[c.file] = c.sizeBytes
    if (grew && paneActive) hits[c.file] = (hits[c.file] ?? 0) + 1
  }

  const reached = candidates.filter((c) => !claimed.has(c.file) && (hits[c.file] ?? 0) >= 2)
  let bound: string | null = null
  if (reached.length === 1) {
    bound = reached[0].file
  } else if (reached.length > 1) {
    // empate: mtimeMs mais próximo de spawnedAt.
    bound = reached.reduce((best, cur) =>
      Math.abs(cur.mtimeMs - spawnedAt) < Math.abs(best.mtimeMs - spawnedAt) ? cur : best,
    ).file
  }

  return { state: { hits, lastSize }, bound }
}
