import type { MemoryFact } from '@shared/memory'

// Tag reservada: fatos assim marcados entram incondicionalmente no bloco de memórias
// (decisão provisória §4.3) — útil para invariantes do projeto ("nunca commitar em main").
const ALWAYS_TAG = 'sempre'

// stopwords mínimas PT/EN — não pretende ser exaustiva, só reduz ruído de conectivos comuns.
const STOPWORDS = new Set([
  'que', 'para', 'com', 'uma', 'dos', 'das', 'nos', 'nas', 'por', 'sem', 'seu', 'sua',
  'seus', 'suas', 'este', 'esta', 'isso', 'esse', 'essa', 'como', 'mas', 'mais', 'ser',
  'foi', 'são', 'está', 'não', 'sim', 'the', 'and', 'for', 'with', 'that', 'this', 'from',
  'are', 'was', 'were', 'have', 'has', 'had', 'you', 'your', 'not',
])

/** lowercase, split por não-alfanumérico (unicode), descarta tokens com <3 chars e stopwords. */
export function tokenize(s: string): string[] {
  const lower = s.toLocaleLowerCase()
  const parts = lower.split(/[^\p{L}\p{N}]+/u).filter(Boolean)
  return parts.filter((t) => t.length >= 3 && !STOPWORDS.has(t))
}

/**
 * score(fato) = 2·|tokens do briefing ∩ tokens do texto| + 3·|tokens do briefing ∩ tags|
 * fatos com a tag 'sempre' entram incondicionalmente (antes dos pontuados, dentro de `max`).
 * Nunca lança.
 */
export function relevantFacts(facts: MemoryFact[], briefing: string, max = 8): MemoryFact[] {
  try {
    const briefingTokens = new Set(tokenize(briefing ?? ''))
    const always = facts.filter((f) => f.tags.includes(ALWAYS_TAG)).sort((a, b) => b.ts - a.ts)
    const alwaysIds = new Set(always.map((f) => f.id))
    const rest = facts.filter((f) => !alwaysIds.has(f.id))

    const scored = rest
      .map((f) => {
        const textTokens = new Set(tokenize(f.text))
        const tagTokens = new Set(f.tags.flatMap((t) => tokenize(t)))
        let textOverlap = 0
        let tagOverlap = 0
        for (const t of briefingTokens) {
          if (textTokens.has(t)) textOverlap++
          if (tagTokens.has(t)) tagOverlap++
        }
        return { fact: f, score: 2 * textOverlap + 3 * tagOverlap }
      })
      .filter((x) => x.score > 0)
    scored.sort((a, b) => (b.score - a.score) || (b.fact.ts - a.fact.ts))

    return [...always, ...scored.map((x) => x.fact)].slice(0, Math.max(0, max))
  } catch {
    return []
  }
}

/**
 * '' se vazio; senão bloco markdown com uma linha por fato. Corta na última linha
 * completa que couber em maxChars e anexa "(+N fatos omitidos)". Nunca lança.
 */
export function renderMemoryBlock(facts: MemoryFact[], maxChars = 4000): string {
  try {
    if (!facts.length) return ''
    const header = '## Memórias do projeto (gravadas por agentes/usuário — podem estar desatualizadas)\n'
    const lines = facts.map((f) => {
      const tags = f.tags.length ? `[${f.tags.join(',')}] ` : ''
      const date = new Date(f.ts).toISOString().slice(0, 10)
      return `- ${tags}${f.text} (${f.author}, ${date})\n`
    })

    let out = header
    let omitted = 0
    for (let i = 0; i < lines.length; i++) {
      const candidate = out + lines[i]
      if (candidate.length > maxChars) { omitted = lines.length - i; break }
      out = candidate
    }
    if (omitted > 0) out += `(+${omitted} fatos omitidos)`
    return out
  } catch {
    return ''
  }
}
