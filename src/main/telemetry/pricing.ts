// F7 §4.7 — tabela modelo→$/MTok. Valores da tabela pública Anthropic (conferir/atualizar
// periodicamente). Cache write = 1.25×in (TTL 5m). Cache read varia por modelo: 0.1×in na
// maioria, 0.05× em Opus 5.5 / Sonnet 5.5 e 0.025× em Fable/Mythos 5.1 e 5.2. Custo é sempre
// "equivalente API", nunca cobrança real (Apêndice).
import type { RawUsageTotals } from './parsers/claudeParser'

export interface ModelPrice { inPerMTok: number; outPerMTok: number; cacheWritePerMTok: number; cacheReadPerMTok: number }

interface Family { pattern: RegExp; price: ModelPrice }

const price = (inPerMTok: number, outPerMTok: number, cacheReadPerMTok: number): ModelPrice =>
  ({ inPerMTok, outPerMTok, cacheWritePerMTok: inPerMTok * 1.25, cacheReadPerMTok })

// Ordem importa: o primeiro padrão que casa vence, então versões específicas vêm antes da
// família genérica. `(?!\d)` impede que um sufixo de data (ex.: claude-opus-4-20250514) seja
// lido como número de versão.
const FAMILIES: Family[] = [
  { pattern: /claude-(fable|mythos)-5-2(?!\d)/, price: price(8, 40, 0.20) },
  { pattern: /claude-(fable|mythos)-5-1(?!\d)/, price: price(10, 50, 0.25) },
  { pattern: /claude-(fable|mythos)-5/, price: price(10, 50, 1.00) },
  { pattern: /claude-opus-5-5(?!\d)/, price: price(4, 20, 0.20) },
  { pattern: /claude-opus-5/, price: price(5, 25, 0.50) },
  { pattern: /claude-opus-4-[5-9](?!\d)/, price: price(5, 25, 0.50) },
  // Opus 4 / 4.1 (aposentados, mas ainda presentes em sessões antigas): preço cheio.
  { pattern: /claude-opus-4/, price: price(15, 75, 1.50) },
  { pattern: /claude-sonnet-5-5(?!\d)/, price: price(2, 10, 0.10) },
  { pattern: /claude-sonnet-5/, price: price(2, 10, 0.20) },
  { pattern: /claude-sonnet/, price: price(3, 15, 0.30) },
  // Haiku 5.5: faixa de prompt ≤100K tokens (acima disso custa 5×; não distinguimos aqui).
  { pattern: /claude-haiku-5-5(?!\d)/, price: price(0.10, 0.50, 0.01) },
  { pattern: /claude-haiku/, price: price(1, 5, 0.10) },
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
