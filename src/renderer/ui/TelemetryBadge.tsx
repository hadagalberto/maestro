import type { PaneTelemetry } from '@shared/telemetry'

// F7 §4.17 — 999 → '999'; 9_700 → '9.7k'; 132_400 → '132k'; 1_300_000 → '1.3M'.
export function fmtTokens(n: number): string {
  if (n < 1000) return String(Math.round(n))
  const scale = n < 1_000_000 ? { div: 1_000, suffix: 'k' } : { div: 1_000_000, suffix: 'M' }
  const v = n / scale.div
  // decimal só quando ajuda a distinguir (9.7k) — número redondo fica limpo (2k, 12k).
  const s = v < 10 && !Number.isInteger(v) ? v.toFixed(1) : String(Math.round(v))
  return `${s}${scale.suffix}`
}

// '$0.14'; < $0.01 → '<$0.01' (evita mostrar '$0.00' pra custo real >0 mas minúsculo).
export function fmtCost(usd: number): string {
  if (usd > 0 && usd < 0.01) return '<$0.01'
  return `$${usd.toFixed(2)}`
}

export function TelemetryBadge({ t }: { t: PaneTelemetry | null }) {
  if (!t || t.source === 'none') return null

  if (t.source === 'estimate') {
    return (
      <span className="shrink-0 truncate text-[10px] text-zinc-500" title="estimativa aproximada por bytes de output do PTY (~4 bytes/token) — nenhum session file identificado">
        ~{fmtTokens(t.tokensOut)} out
      </span>
    )
  }

  // 'claude' | 'codex'
  const totalIn = t.tokensIn + t.cacheRead + t.cacheWrite
  const cost = t.costUsd != null ? `${fmtCost(t.costUsd)}${t.costIncomplete ? '~' : ''}` : null
  const title = [
    t.model ? `modelo: ${t.model}` : null,
    `cache read: ${fmtTokens(t.cacheRead)} · cache write: ${fmtTokens(t.cacheWrite)}`,
    t.sessionFile ? `arquivo: ${t.sessionFile}` : null,
    'custo estimado equivalente API — não é cobrança real (planos Max/Plus não pagam por token)',
    t.costIncomplete ? 'parte dos tokens veio de um modelo fora da tabela de preços — custo parcial' : null,
  ].filter(Boolean).join('\n')

  return (
    <span className="shrink-0 truncate text-[10px] text-zinc-500" title={title}>
      {cost ? `${cost} · ` : ''}{fmtTokens(totalIn)} in · {fmtTokens(t.tokensOut)} out
    </span>
  )
}
