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

/** Chip de métrica do header do pane — um número por chip, com tooltip próprio. */
function Chip({ label, title, tone, dot, testId }: {
  label: string
  title: string
  tone?: string
  dot?: string
  testId: string
}) {
  return (
    <span
      title={title}
      data-testid={testId}
      className={`flex shrink-0 items-center gap-1 rounded-sm bg-zinc-800/70 px-1 text-[10px] tabular-nums ${tone ?? 'text-zinc-400'}`}
    >
      {dot && <span className="h-1 w-1 shrink-0 rounded-full" style={{ background: dot }} />}
      {label}
    </span>
  )
}

/**
 * Telemetria do pane em chips separados — custo · entrada · saída · cache lido (R)
 * · cache escrito (W). Cada número isolado e com tooltip próprio: o header fica
 * legível de relance, sem esconder as métricas num texto corrido.
 */
export function TelemetryBadge({ t }: { t: PaneTelemetry | null }) {
  if (!t || t.source === 'none') return null

  if (t.source === 'estimate') {
    return (
      <Chip
        testId="tele-estimate"
        label={`~${fmtTokens(t.tokensOut)}`}
        title="estimativa aproximada por bytes de output do PTY (~4 bytes/token) — nenhum session file identificado"
      />
    )
  }

  // 'claude' | 'codex'
  const costLabel = t.costUsd != null ? `${fmtCost(t.costUsd)}${t.costIncomplete ? '~' : ''}` : null
  const costTitle = [
    'custo estimado equivalente API — não é cobrança real (planos Max/Plus não pagam por token)',
    t.costIncomplete ? 'parte dos tokens veio de um modelo fora da tabela de preços — custo parcial' : null,
  ].filter(Boolean).join('\n')
  const ctx = [
    t.model ? `modelo: ${t.model}` : null,
    t.sessionFile ? `arquivo: ${t.sessionFile}` : null,
  ].filter(Boolean).join('\n')

  return (
    <>
      {costLabel && <Chip testId="tele-cost" label={costLabel} title={costTitle} tone="text-amber-300/90" />}
      <Chip
        testId="tele-in"
        label={fmtTokens(t.tokensIn)}
        title={`entrada não-cacheada: ${t.tokensIn.toLocaleString('pt-BR')} tokens${ctx ? `\n${ctx}` : ''}`}
      />
      <Chip
        testId="tele-out"
        label={fmtTokens(t.tokensOut)}
        title={`saída: ${t.tokensOut.toLocaleString('pt-BR')} tokens`}
        dot="#3fb950"
      />
      {t.cacheRead > 0 && (
        <Chip testId="tele-r" label={`R${fmtTokens(t.cacheRead)}`} title={`cache lido: ${t.cacheRead.toLocaleString('pt-BR')} tokens`} />
      )}
      {t.cacheWrite > 0 && (
        <Chip testId="tele-w" label={`W${fmtTokens(t.cacheWrite)}`} title={`cache escrito: ${t.cacheWrite.toLocaleString('pt-BR')} tokens`} />
      )}
    </>
  )
}
