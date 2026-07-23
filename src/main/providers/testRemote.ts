// F9 — teste de conectividade REAL contra o endpoint remoto (botão "testar" do painel
// Providers). Decisão do consultor (não é "chamada arbitrária": é user-initiated, contra
// URL que o próprio usuário digitou, sem contexto SSRF de servidor — mesmo precedente que
// a pré-spec S2 já blessa pro SttService/endpoint OpenAI-compat custom).
//
// GET `${baseUrl sem barra final}/models` com Authorization: Bearer <key>. A key NUNCA
// aparece em mensagem/log — só usada no header da requisição.
import type { RemoteProviderConfig } from '@shared/providers'

export type FetchImpl = typeof fetch

function isLoopbackHost(host: string): boolean {
  const h = host.toLowerCase()
  return h === 'localhost' || h === '127.0.0.1' || h === '[::1]' || h === '::1'
}

export async function testConnectivity(
  p: RemoteProviderConfig,
  key: string,
  fetchImpl: FetchImpl = fetch,
): Promise<{ ok: boolean; message?: string }> {
  let url: URL
  try {
    url = new URL(p.baseUrl)
  } catch {
    return { ok: false, message: 'baseUrl inválida' }
  }

  // Guardrail de transporte: a key viaja como Bearer — só permitimos http: em loopback
  // (Ollama/LM Studio rodando local); qualquer host remoto exige https.
  if (url.protocol === 'http:' && !isLoopbackHost(url.hostname)) {
    return { ok: false, message: 'use https' }
  }

  const base = p.baseUrl.replace(/\/+$/, '')
  const endpoint = `${base}/models`

  try {
    const res = await fetchImpl(endpoint, {
      method: 'GET',
      headers: { Authorization: `Bearer ${key}` },
      signal: AbortSignal.timeout(8000),
    })
    if (res.ok) return { ok: true, message: 'conectado (HTTP 2xx)' }
    if (res.status === 401 || res.status === 403) {
      return { ok: false, message: `endpoint alcançável, key rejeitada (HTTP ${res.status})` }
    }
    return { ok: false, message: `HTTP ${res.status}` }
  } catch (err) {
    const raw = err instanceof Error ? err.message : String(err)
    const truncated = raw.length > 120 ? `${raw.slice(0, 120)}…` : raw
    return { ok: false, message: `não alcançável: ${truncated}` }
  }
}
