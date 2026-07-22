// F7 §4.7 — tabela modelo→$/MTok. Decisão provisória: valores da tabela pública Anthropic
// em 2026-06 (conferir/atualizar periodicamente); cache write = 1.25×in (TTL 5m), cache
// read = 0.1×in. Custo é sempre "equivalente API", nunca cobrança real (Apêndice).
import type { RawUsageTotals } from './parsers/claudeParser'

export interface ModelPrice { inPerMTok: number; outPerMTok: number; cacheWritePerMTok: number; cacheReadPerMTok: number }

interface Family { pattern: RegExp; price: ModelPrice }

const FAMILIES: Family[] = [
  { pattern: /claude-(fable|mythos)-5/, price: { inPerMTok: 10.00, outPerMTok: 50.00, cacheWritePerMTok: 12.50, cacheReadPerMTok: 1.00 } },
  { pattern: /claude-opus-4/, price: { inPerMTok: 5.00, outPerMTok: 25.00, cacheWritePerMTok: 6.25, cacheReadPerMTok: 0.50 } },
  { pattern: /claude-sonnet/, price: { inPerMTok: 3.00, outPerMTok: 15.00, cacheWritePerMTok: 3.75, cacheReadPerMTok: 0.30 } },
  { pattern: /claude-haiku/, price: { inPerMTok: 1.00, outPerMTok: 5.00, cacheWritePerMTok: 1.25, cacheReadPerMTok: 0.10 } },
]

// Match por família (regex sobre o id do modelo). gpt-*/codex e demais → null (desconhecido).
export function priceFor(model: string): ModelPrice | null {
  const f = FAMILIES.find((fam) => fam.pattern.test(model))
  return f ? f.price : null
}

export function costUsd(model: string, u: RawUsageTotals): number | null {
  const p = priceFor(model)
  if (!p) return null
  const MTOK = 1_000_000
  return (
    (u.tokensIn / MTOK) * p.inPerMTok +
    (u.tokensOut / MTOK) * p.outPerMTok +
    (u.cacheWrite / MTOK) * p.cacheWritePerMTok +
    (u.cacheRead / MTOK) * p.cacheReadPerMTok
  )
}
