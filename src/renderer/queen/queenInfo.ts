let cache: { url: string; token: string } | null = null

export async function loadQueenEnv(): Promise<void> {
  const i = await window.term.invoke('queen:info', undefined)
  // sempre reatribui: queen parada limpa o cache (permite re-load e testes unitários)
  cache = i.running && i.url && i.token ? { url: i.url, token: i.token } : null
}

/** Env da Queen por pane — URL com `?tid=` para a sessão MCP filtrar tools por role (F3). */
export function queenEnv(terminalId: string): Record<string, string> {
  return cache
    ? { MAESTRO_MCP_URL: `${cache.url}?tid=${terminalId}`, MAESTRO_MCP_TOKEN: cache.token }
    : {}
}
