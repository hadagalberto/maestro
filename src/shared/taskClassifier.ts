// F8 (Harness automático) — classificador heurístico (design §4). PURO e DETERMINÍSTICO:
// mesma entrada → mesma saída, sempre, sem I/O e sem chamar nenhum modelo. Roda igual no
// renderer (MissionWizard) e no main (agent_invoke) por não depender de nenhum dos dois.

import type { Complexity, TaskTag, TaskType } from './taskTypes'
import { COMPLEXITIES, TASK_TYPES } from './taskTypes'

export interface Signal {
  /** id estável do sinal que casou, ex. 'verbo:corrigir', 'artefato:*.test.*' */
  id: string
  /** contribuição inteira, positiva (sinais de complexidade podem ser negativos — ver §4.3) */
  weight: number
  target: TaskType | Complexity | TaskTag
  /** trecho do intake que casou (≤ 60 chars) — explicabilidade obrigatória (design §4.5) */
  evidence: string
}

export interface Classification {
  /** null = score insuficiente (piso duro) → NÃO aplica a tabela, comportamento idêntico a hoje */
  type: TaskType | null
  complexity: Complexity
  tags: TaskTag[]
  /** 0..1 — (s1 - s2) / s1 entre os dois tipos de maior score */
  confidence: number
  /** ordenados por peso desc; a UI mostra os 3 primeiros */
  signals: Signal[]
  source: 'heuristica' | 'llm' | 'usuario'
  /** presente quando o modo LLM falhou e caiu de volta na heurística */
  fallbackFrom?: 'llm'
}

export interface ClassifyOpts {
  /** subtarefa herda contexto do pai: pequeno bônus (peso 1) ao score do tipo do pai —
   *  nunca decide sozinho (o piso duro e o tie-break continuam valendo). */
  parentType?: TaskType
  /** a tarefa é item de um lote homogêneo — não é detectado por texto, vem de fora (o
   *  chamador sabe que está fanout-ando um lote; ver design §2, tag `fanout`). */
  fanout?: boolean
}

// ── normalização (design §4.2: minúsculas, sem acento, espaço colapsado) ────────────────

function normalize(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
}

const EVIDENCE_MAX = 60

/** Extrai o trecho original (preserva acento/caixa) na mesma janela de índice do texto
 *  normalizado — normalize() não muda o comprimento (NFD + strip de combining marks
 *  devolve 1 char por char de origem), então os índices alinham. */
function evidenceAt(raw: string, index: number, len: number): string {
  const snippet = raw.slice(Math.max(0, index), Math.max(0, index) + len)
  return snippet.length > EVIDENCE_MAX ? snippet.slice(0, EVIDENCE_MAX) : snippet
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

// ── §4.2 — sinais de tipo ────────────────────────────────────────────────────────────────

const TYPE_TIEBREAK: readonly TaskType[] = [
  'review', 'fix', 'investigate', 'test', 'refactor', 'feature', 'design', 'ops', 'docs',
]

/** família 1/6 — raízes de verbo (PT + EN), casadas por prefixo de palavra. */
const VERB_ROOTS: Record<TaskType, readonly string[]> = {
  fix: ['corrig', 'consert', 'fix', 'quebr'],
  feature: ['adicion', 'cri', 'creat', 'implement', 'add', 'build'],
  refactor: ['refator', 'refactor', 'extrai', 'simplific', 'limp', 'otimiz'],
  investigate: ['investig', 'entend', 'descobr', 'discover', 'compar', 'avali', 'evaluat', 'why'],
  review: ['revis', 'review', 'audit', 'analis'],
  test: ['test', 'cobr', 'coverage'],
  docs: ['document', 'readme'],
  design: ['desenh', 'design', 'estiliz', 'style', 'layout', 'mockup'],
  ops: ['atualiz', 'updat', 'bump', 'migr', 'config'],
}

function firstToken(norm: string): { word: string; index: number } | null {
  const m = /[a-z0-9]+/.exec(norm)
  if (!m) return null
  return { word: m[0], index: m.index }
}

function rootRegex(roots: readonly string[]): RegExp {
  const alt = roots.map(escapeRegExp).join('|')
  return new RegExp(`(?<![a-z0-9])(?:${alt})`, 'g')
}

/** família 2 — evidência de defeito colada (stack trace, `Error:`, exit code…) → fix. */
const DEFECT_EVIDENCE = [
  /error\s*:/,
  /exit code\s*\d+/,
  /expected[^\n]{0,80}received/,
  /stack trace/,
  /traceback \(most recent call last\)/,
  /typeerror|referenceerror|rangeerror/,
  /undefined is not (a function|an object)/,
  /cannot read propert(y|ies)/,
  /(?<![a-z0-9])at [a-z_$][\w.$]*\s*\(/,
]

/** família 3 — pergunta sem imperativo (começa com interrogativo, termina em `?`) → investigate. */
const QUESTION_START =
  /^(por que|porque|como|onde|qual|quando|quem|o que|why|how|where|which|when|who|what)\b/

/** família 4 — artefato citado. */
const ARTIFACT_RULES: { id: string; pattern: RegExp; target: TaskType }[] = [
  { id: 'artefato:*.test.*', pattern: /\.test\.\w+|__tests__/, target: 'test' },
  { id: 'artefato:*.md/readme', pattern: /\.md\b|readme|changelog/, target: 'docs' },
  { id: 'artefato:package/ci', pattern: /package\.json|package-lock|yarn\.lock|pnpm-lock|\.github\/workflows/, target: 'ops' },
  { id: 'artefato:pr/diff', pattern: /\beste pr\b|\bo diff\b|#\d+/, target: 'review' },
]
// design: *.css/*.tsx SÓ conta como sinal de design quando junto de um link de Figma —
// isolado, .tsx sozinho é comum demais e não discrimina nada.
const DESIGN_ARTIFACT = { css: /\.css\b|\.tsx\b/, figma: /figma\.com/ }

/** família 5 — termo de domínio. */
const DOMAIN_TERMS: { id: string; pattern: RegExp; target: TaskType; tag?: TaskTag }[] = [
  { id: 'dominio:owasp', pattern: /\bowasp\b/, target: 'review', tag: 'risco:alto' },
  { id: 'dominio:cve', pattern: /\bcve[-\s]?\d*\b/, target: 'review', tag: 'risco:alto' },
  { id: 'dominio:xss', pattern: /\bxss\b/, target: 'review', tag: 'risco:alto' },
  { id: 'dominio:injecao', pattern: /injec[aã]o|injection/, target: 'review', tag: 'risco:alto' },
  { id: 'dominio:token-exposto', pattern: /token exposto|exposed token/, target: 'review', tag: 'risco:alto' },
  { id: 'dominio:vulneravel', pattern: /vulnera(vel|ble|bilidade)/, target: 'review', tag: 'risco:alto' },
  { id: 'dominio:a11y', pattern: /\ba11y\b|contraste|\bwcag\b/, target: 'review' },
  { id: 'dominio:landing', pattern: /\blanding\b|\bhero\b|\bcta\b|styleboard/, target: 'design' },
  { id: 'dominio:perf', pattern: /lighthouse|latenc(ia|y)|\bp95\b|performance|\blent[ao]\b|\bslow\b/, target: 'refactor' },
]

function typeSignals(raw: string, norm: string): Signal[] {
  const out: Signal[] = []

  const first = firstToken(norm)
  if (first) {
    for (const type of TASK_TYPES) {
      if (VERB_ROOTS[type].some((root) => first.word.startsWith(root))) {
        out.push({
          id: `verbo-inicial:${type}`,
          weight: 3,
          target: type,
          evidence: evidenceAt(raw, first.index, first.word.length),
        })
      }
    }
    // família 6 — verbo secundário: só a partir do fim do primeiro token, um sinal por tipo.
    const rest = norm.slice(first.index + first.word.length)
    const restOffset = first.index + first.word.length
    for (const type of TASK_TYPES) {
      const m = rootRegex(VERB_ROOTS[type]).exec(rest)
      if (m) {
        out.push({
          id: `verbo-meio:${type}`,
          weight: 1,
          target: type,
          evidence: evidenceAt(raw, restOffset + m.index, m[0].length),
        })
      }
    }
  }

  for (const pattern of DEFECT_EVIDENCE) {
    const m = pattern.exec(norm)
    if (m) {
      out.push({ id: 'evidencia:defeito', weight: 3, target: 'fix', evidence: evidenceAt(raw, m.index, m[0].length) })
      break // um sinal de evidência de defeito basta
    }
  }

  const trimmed = norm.trim()
  if (QUESTION_START.test(trimmed) && trimmed.endsWith('?')) {
    const m = QUESTION_START.exec(trimmed)!
    const idx = norm.indexOf(trimmed) + m.index
    out.push({ id: 'pergunta:sem-imperativo', weight: 2, target: 'investigate', evidence: evidenceAt(raw, idx, m[0].length) })
  }

  for (const rule of ARTIFACT_RULES) {
    const m = rule.pattern.exec(norm)
    if (m) out.push({ id: rule.id, weight: 2, target: rule.target, evidence: evidenceAt(raw, m.index, m[0].length) })
  }
  {
    const cssMatch = DESIGN_ARTIFACT.css.exec(norm)
    const figmaMatch = DESIGN_ARTIFACT.figma.exec(norm)
    if (cssMatch && figmaMatch) {
      out.push({ id: 'artefato:css+figma', weight: 2, target: 'design', evidence: evidenceAt(raw, figmaMatch.index, figmaMatch[0].length) })
    }
  }

  for (const term of DOMAIN_TERMS) {
    const m = term.pattern.exec(norm)
    if (!m) continue
    const evidence = evidenceAt(raw, m.index, m[0].length)
    out.push({ id: term.id, weight: 2, target: term.target, evidence })
    // termo de domínio pode carregar tag (ex.: OWASP → risco:alto) — sinal separado para a
    // tag aparecer no agregador de tags e na explicabilidade (§4.5), sem inflar o score do tipo.
    if (term.tag) out.push({ id: `${term.id}:tag`, weight: 2, target: term.tag, evidence })
  }

  return out
}

// ── §4.3 — sinais de complexidade (eixo independente, soma tudo) ────────────────────────

const VAGUE_TERMS = /melhorar|deixar bom|dar uma olhada|modernizar|improve|make it better|take a look|modernize/
const AMPLO_PHRASE = /todo o projeto|todos os arquivos|entire project|whole project|all files/
const EXPLORE_PHRASE = /nao sei onde|descobrir|achar onde|don'?t know where|figure out where/
const RISK_TERMS = /\bauth\b|login|senha|password|pagamento|cobranca|\bbilling\b|\bpii\b|dado de cliente|customer data|migra[cç]?ao de banco|database migration|producao|production|\bdeploy\b|segredo|\bsecret\b|api key|chave de api/
const EXTERNAL_DEP_TERMS = /api de terceiro|third-party api|credencial|credential|\bwebhook\b|network request/
const VERIFICATION_TERMS = /npm (test|run)|yarn test|pnpm test|pytest|go test|dado.{0,20}quando.{0,20}entao|given.{0,20}when.{0,20}then|`[^`]+`/
const REPRO_TERMS = /passos para reproduzir|steps to reproduce|comando que falha|failing command|^\s*\d+[.)]\s/m
const FILE_TOKEN = /[\w][\w./-]*\.[a-z0-9]{1,6}\b/g

function countDistinctFiles(norm: string): number {
  const found = new Set<string>()
  for (const m of norm.matchAll(FILE_TOKEN)) found.add(m[0])
  return found.size
}

function complexitySignals(raw: string, norm: string, intakeLen: number): Signal[] {
  const out: Signal[] = []

  const hasVerification = VERIFICATION_TERMS.test(norm)
  const hasVague = VAGUE_TERMS.exec(norm)
  if (!hasVerification && hasVague) {
    out.push({ id: 'complexidade:ambiguidade', weight: 2, target: 'fronteira' as Complexity, evidence: evidenceAt(raw, hasVague.index, hasVague[0].length) })
  }

  const amploMatch = AMPLO_PHRASE.exec(norm)
  const fileCount = countDistinctFiles(norm)
  if (amploMatch || fileCount >= 5) {
    const ev = amploMatch ? evidenceAt(raw, amploMatch.index, amploMatch[0].length) : `${fileCount} arquivos citados`
    out.push({ id: 'complexidade:escopo-amplo', weight: 3, target: 'escopo:amplo', evidence: ev })
  } else if (fileCount >= 2) {
    out.push({ id: 'complexidade:escopo-2-4', weight: 1, target: 'media' as Complexity, evidence: `${fileCount} arquivos citados` })
  }

  const exploreMatch = EXPLORE_PHRASE.exec(norm)
  const codeLikeType = ['fix', 'feature', 'refactor'] as const
  const looksLikeCodeRequest = codeLikeType.some((t) => VERB_ROOTS[t].some((root) => norm.includes(root)))
  if (exploreMatch || (fileCount === 0 && looksLikeCodeRequest)) {
    const ev = exploreMatch ? evidenceAt(raw, exploreMatch.index, exploreMatch[0].length) : 'nenhum caminho citado'
    out.push({ id: 'complexidade:exploracao', weight: 2, target: 'desconhecido', evidence: ev })
  }

  const riskMatch = RISK_TERMS.exec(norm)
  if (riskMatch) {
    out.push({ id: 'complexidade:risco', weight: 3, target: 'risco:alto', evidence: evidenceAt(raw, riskMatch.index, riskMatch[0].length) })
  }

  const depMatch = EXTERNAL_DEP_TERMS.exec(norm)
  if (depMatch) {
    out.push({ id: 'complexidade:dependencia-externa', weight: 1, target: 'media' as Complexity, evidence: evidenceAt(raw, depMatch.index, depMatch[0].length) })
  }

  const verifMatch = VERIFICATION_TERMS.exec(norm)
  if (verifMatch) {
    out.push({ id: 'complexidade:verificacao-declarada', weight: -2, target: 'trivial' as Complexity, evidence: evidenceAt(raw, verifMatch.index, verifMatch[0].length) })
  }

  const reproMatch = REPRO_TERMS.exec(norm)
  if (reproMatch) {
    out.push({ id: 'complexidade:repro-declarada', weight: -1, target: 'trivial' as Complexity, evidence: evidenceAt(raw, reproMatch.index, reproMatch[0].length) })
  }

  if (intakeLen > 1500) {
    out.push({ id: 'complexidade:tamanho', weight: 1, target: 'complexa' as Complexity, evidence: `${intakeLen} chars` })
  }

  return out
}

function complexityFromScore(score: number): Complexity {
  if (score <= 0) return 'trivial'
  if (score <= 2) return 'simples'
  if (score <= 4) return 'media'
  if (score <= 7) return 'complexa'
  return 'fronteira'
}

const COMPLEXITY_RANK: Record<Complexity, number> = Object.fromEntries(
  COMPLEXITIES.map((c, i) => [c, i]),
) as Record<Complexity, number>

// ── classify ──────────────────────────────────────────────────────────────────────────

export function classify(intake: string, opts?: ClassifyOpts): Classification {
  const raw = intake ?? ''
  const norm = normalize(raw)

  const allTypeSignals = typeSignals(raw, norm)
  const allComplexitySignals = complexitySignals(raw, norm, raw.length)

  // scores por tipo
  const scores: Record<TaskType, number> = Object.fromEntries(TASK_TYPES.map((t) => [t, 0])) as Record<TaskType, number>
  for (const s of allTypeSignals) {
    if ((TASK_TYPES as readonly string[]).includes(s.target as string)) {
      scores[s.target as TaskType] += s.weight
    }
  }

  // herança de contexto do pai (§4.1): bônus fraco, nunca decide sozinho.
  const parentSignals: Signal[] = []
  if (opts?.parentType) {
    scores[opts.parentType] += 1
    parentSignals.push({ id: 'contexto:pai', weight: 1, target: opts.parentType, evidence: `parentType=${opts.parentType}` })
  }

  // ordena por (score desc, ordem fixa de desempate)
  const ranked = [...TASK_TYPES].sort((a, b) => {
    if (scores[b] !== scores[a]) return scores[b] - scores[a]
    return TYPE_TIEBREAK.indexOf(a) - TYPE_TIEBREAK.indexOf(b)
  })
  const winner = ranked[0]
  const s1 = scores[winner]
  const s2 = scores[ranked[1]]

  const type: TaskType | null = s1 < 3 ? null : winner
  const confidence = s1 < 3 ? 0 : s1 === 0 ? 0 : (s1 - s2) / s1

  // complexidade — soma independente, todos os sinais avaliados
  let complexityScore = 0
  for (const s of allComplexitySignals) {
    if (s.id.startsWith('complexidade:')) complexityScore += s.weight
  }
  let complexity = complexityFromScore(complexityScore)
  // piso por tipo: investigate/review nunca abaixo de 'media' (natureza da tarefa, não do texto)
  if ((type === 'investigate' || type === 'review') && COMPLEXITY_RANK[complexity] < COMPLEXITY_RANK.media) {
    complexity = 'media'
  }

  // tags — dedupe por Set, na ordem declarada em TaskTag
  const tagSet = new Set<TaskTag>()
  for (const s of [...allTypeSignals, ...allComplexitySignals]) {
    if (s.target === 'risco:alto' || s.target === 'escopo:amplo' || s.target === 'desconhecido' || s.target === 'fanout') {
      tagSet.add(s.target)
    }
  }
  if (opts?.fanout) tagSet.add('fanout')
  const tags = [...tagSet]

  const signals = [...allTypeSignals, ...parentSignals, ...allComplexitySignals].sort((a, b) => b.weight - a.weight)

  return { type, complexity, tags, confidence, signals, source: 'heuristica' }
}
