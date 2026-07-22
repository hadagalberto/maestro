import { paneToken } from '@shared/queen'

let cache: { url: string; token: string } | null = null

export async function loadQueenEnv(): Promise<void> {
  const i = await window.term.invoke('queen:info', undefined)
  // sempre reatribui: queen parada limpa o cache (permite re-load e testes unitários)
  cache = i.running && i.url && i.token ? { url: i.url, token: i.token } : null
}

/**
 * Env da Queen por pane (F4): a identidade vai no TOKEN (`<base>.<terminalId>`), não mais
 * na URL. A Queen deriva o terminalId do token por-pane e filtra tools por role. A URL
 * volta a ser crua (o `?tid=` client-asserted do F3 foi substituído).
 */
export function queenEnv(terminalId: string): Record<string, string> {
  return cache
    ? { MAESTRO_MCP_URL: cache.url, MAESTRO_MCP_TOKEN: paneToken(cache.token, terminalId) }
    : {}
}
