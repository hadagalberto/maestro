// F8 (Harness automático) — tabela tipo de tarefa → harness (design §3). Mesma classe de
// builtinRecipes.ts: dado em código, sem I/O, testável. `effectiveHarness` é o ponto de
// override do usuário (settings, futuro H6) — merge raso, campo a campo, por tipo.

import type { AgentRole, EffortLevel } from './types'
import type { RecipeGate } from './recipes'
import type { TaskType } from './taskTypes'
import { TASK_TYPES } from './taskTypes'
import type { CliId } from './providers'
import { KNOWN_CLIS } from './providers'

export type ModelTier = 'barato' | 'medio' | 'forte'
export const MODEL_TIERS: readonly ModelTier[] = ['barato', 'medio', 'forte']

const EFFORT_LEVELS: readonly EffortLevel[] = ['minimal', 'low', 'medium', 'high', 'xhigh']

/**
 * Dados originais (texto nosso) que alimentam o §6.3 do design — a variação do template de
 * briefing por tipo. Só o contrato de dados entra aqui; o renderizador (`renderBriefing`,
 * H4 do plano de build) fica para uma fase seguinte.
 */
export interface BriefingProfile {
  /** o que o bloco 6 (verificação) exige para este tipo */
  verificacao: string
  /** o que vai no bloco 7 (entregável) */
  entregavel: string
  /** ênfase ou bloco extra específico do tipo */
  enfase: string
}

export interface HarnessEntry {
  type: TaskType
  /** role SUGERIDO — escolhe o agente do roster, nunca sobrescreve Profile.role
   *  (invariante de resolveHarness: role é identidade do agente, ver agents.ts). */
  role: AgentRole
  /** tier base; complexidade desloca ±1 fora deste módulo (glue de integração, H3). */
  tier: ModelTier
  /**
   * CLI forçado para este tipo. Ausente (builtin) = o CLI é o do profile do agente, como
   * sempre foi. Presente: o pane roda no binário deste CLI mantendo o resto do profile
   * (role, cwd, env, cor) — ver paneFromProfile. Também escolhe a coluna de `modelTiers`
   * usada para resolver o tier em modelo concreto.
   */
  cli?: CliId
  /**
   * Modelo concreto para este tipo. Vence o tier: com `model` preenchido, `modelTiers`
   * nem é consultado. Ausente = tier → modelTiers (comportamento atual).
   */
  model?: string
  effortFloor: EffortLevel
  effortCeil: EffortLevel
  /** ids de skill do registry (catalog_install) recomendados para este tipo. */
  skills: string[]
  gates: RecipeGate[]
  briefingProfile: BriefingProfile
}

export type HarnessTableEntries = Record<TaskType, HarnessEntry>

export interface HarnessTable {
  version: 1
  entries: HarnessTableEntries
}

// ── §3.2 — defaults ──────────────────────────────────────────────────────────

const ENTRIES: HarnessTableEntries = {
  fix: {
    type: 'fix',
    role: 'executor',
    tier: 'medio',
    effortFloor: 'low',
    effortCeil: 'xhigh',
    skills: ['commit-message-helper'],
    gates: [],
    briefingProfile: {
      verificacao: 'teste que falha antes da correção e passa depois; colar as duas saídas',
      entregavel: 'diff + os dois logs (falhando e passando)',
      enfase: 'o contexto carrega a reprodução; proibido "corrigir" sem reproduzir antes',
    },
  },
  feature: {
    type: 'feature',
    role: 'executor',
    tier: 'forte',
    effortFloor: 'medium',
    effortCeil: 'xhigh',
    skills: ['mst-api-contract'],
    gates: [{ id: 'plano', label: 'Aprovar plano antes de codar', afterPhase: 'plano' }],
    briefingProfile: {
      verificacao: 'teste novo do caminho feliz + 1 borda; build/typecheck',
      entregavel: 'diff + contrato novo documentado',
      enfase: 'o escopo precisa listar o que não vai ser feito agora',
    },
  },
  refactor: {
    type: 'refactor',
    role: 'executor',
    tier: 'medio',
    effortFloor: 'low',
    effortCeil: 'high',
    skills: ['code-reviewer'],
    gates: [{ id: 'suite-verde', label: 'Suíte existente verde antes e depois' }],
    briefingProfile: {
      verificacao: 'suíte existente verde antes e depois; sem teste novo esperado',
      entregavel: 'diff + confirmação de comportamento externo constante',
      enfase: 'proibido mudar comportamento externo "de brinde" durante a refatoração',
    },
  },
  investigate: {
    type: 'investigate',
    role: 'scout',
    tier: 'forte',
    effortFloor: 'medium',
    effortCeil: 'xhigh',
    skills: [],
    gates: [{ id: 'achado', label: 'Aprovar achado antes de qualquer edição' }],
    briefingProfile: {
      verificacao: 'releitura do arquivo ou execução do comando que sustenta cada afirmação',
      entregavel: 'relatório: pergunta → resposta → evidência (arquivo:linha, saída de comando)',
      enfase: 'proibido editar qualquer arquivo; "não dá para saber sem X" é uma entrega válida',
    },
  },
  review: {
    type: 'review',
    role: 'reviewer',
    tier: 'forte',
    effortFloor: 'medium',
    effortCeil: 'xhigh',
    skills: ['code-reviewer', 'mst-api-contract', 'mst-a11y-check', 'mst-visual-qa-checklist'],
    gates: [{ id: 'veredito', label: 'Aprovar veredito antes de correções' }],
    briefingProfile: {
      verificacao: 'reproduzir o achado ou apontar a linha exata; separar confirmado de hipótese',
      entregavel: 'achados priorizados + veredito aprova/reprova + justificativa',
      enfase: 'proibido corrigir o que revisa — correção é outra tarefa',
    },
  },
  test: {
    type: 'test',
    role: 'executor',
    tier: 'barato',
    effortFloor: 'minimal',
    effortCeil: 'medium',
    skills: [],
    gates: [],
    briefingProfile: {
      verificacao: 'os testes novos falham se o comportamento for quebrado de propósito',
      entregavel: 'testes + prova de que detectam regressão',
      enfase: 'proibido alterar o código sob teste só para fazer o teste passar',
    },
  },
  docs: {
    type: 'docs',
    role: 'executor',
    tier: 'barato',
    effortFloor: 'minimal',
    effortCeil: 'medium',
    skills: ['readme-updater', 'changelog-writer', 'pr-description-helper'],
    gates: [],
    briefingProfile: {
      verificacao: 'cada comando/rota citado existe de fato no código',
      entregavel: 'arquivo alterado + lista do que foi verificado',
      enfase: 'proibido inventar flag ou rota que não existe',
    },
  },
  design: {
    type: 'design',
    role: 'executor',
    // Landing/site premium: sobe o teto de effort — tipografia, motion e narrativa pedem modelo forte.
    tier: 'forte',
    effortFloor: 'medium',
    effortCeil: 'xhigh',
    skills: [
      'mst-awwwards-inspiration',
      'mst-landing-premium',
      'mst-asset-brief',
      'mst-visual-qa-checklist',
      'mst-delegation-briefing',
    ],
    gates: [
      { id: 'inspiracao-styleboard', label: 'Aprovar moodboard (princípios Awwwards + paleta/tipo) antes de construir', afterPhase: 'direcao-arte' },
      { id: 'qa-awwwards', label: 'Aprovar QA visual desktop+mobile (hierarquia, motion, CTA, a11y)' },
    ],
    briefingProfile: {
      verificacao:
        'checklist Awwwards/conversão (design, usabilidade, criatividade, conteúdo) + screenshots mobile e desktop; hero legível em ≤3s',
      entregavel:
        'artefato implementado + moodboard/princípios das refs (URLs) + screenshots + notas do que foi inspirado vs inventado',
      enfase:
        'inspirar-se em Awwwards SOTD/single-page (ritmo, tipo, espaço, motion com propósito) — NUNCA clonar marca, layout pixel-a-pixel nem copiar assets de terceiros; prova social só com conteúdo real',
    },
  },
  ops: {
    type: 'ops',
    role: 'executor',
    tier: 'barato',
    effortFloor: 'minimal',
    effortCeil: 'medium',
    skills: [],
    gates: [{ id: 'lockfile-ci', label: 'Aprovar antes de tocar lockfile/CI', afterPhase: 'plano' }],
    briefingProfile: {
      verificacao: 'pipeline/instalação limpa a partir do zero',
      entregavel: 'diff de config + saída do pipeline',
      enfase: 'lockfile e workflow de CI pedem aprovação antes do commit',
    },
  },
}

export const BUILTIN_HARNESS: HarnessTable = { version: 1, entries: ENTRIES }
export const DEFAULT_HARNESS_TABLE: HarnessTableEntries = ENTRIES

// ── §3.3 — tiers → model concreto ────────────────────────────────────────────

export type ModelTiers = Partial<Record<string, Partial<Record<ModelTier, string>>>>

/**
 * Resolve tier abstrato → id de modelo concreto para um CLI (`cli` = kind(command), mesma
 * função de renderer/cli/harness.ts). Ausente em qualquer nível → undefined: a cadeia atual
 * (invocação → profile → orchestratorModel → default do CLI) assume, sem diferença sentida
 * por quem nunca configurou `settings.modelTiers`. PURO.
 */
export function tierModel(cli: string, tier: ModelTier, tiers?: ModelTiers): string | undefined {
  return tiers?.[cli]?.[tier]
}

// ── §3.1 — override do usuário (merge raso, campo a campo) ──────────────────

function isValidTier(v: unknown): v is ModelTier {
  return typeof v === 'string' && (MODEL_TIERS as readonly string[]).includes(v)
}

function isValidEffort(v: unknown): v is EffortLevel {
  return typeof v === 'string' && (EFFORT_LEVELS as readonly string[]).includes(v)
}

function isValidCli(v: unknown): v is CliId {
  return typeof v === 'string' && (KNOWN_CLIS as readonly string[]).includes(v)
}

/** Override aceito por tipo: todo campo é opcional, e `briefingProfile` aceita patch parcial
 *  (merge campo a campo, não substituição do objeto inteiro). */
export type HarnessEntryOverride = Partial<Omit<HarnessEntry, 'briefingProfile'>> & {
  briefingProfile?: Partial<BriefingProfile>
}

/**
 * Tabela efetiva = builtin ⊕ override do usuário, campo a campo, por tipo (mesma mecânica
 * de RecipesStore: builtins ⊕ salvas). Chave de tipo desconhecida no override é ignorada;
 * campo com valor fora do enum (tier/effort) também — nunca lançar por config podre (risco
 * §9 do design: override do usuário não pode quebrar o app). Sem I/O — o caller decide de
 * onde vem o override (settings, arquivo de projeto, etc).
 */
export function effectiveHarness(
  override?: Partial<Record<TaskType, HarnessEntryOverride>>,
): HarnessTableEntries {
  if (!override) return DEFAULT_HARNESS_TABLE

  const out = { ...DEFAULT_HARNESS_TABLE }
  for (const type of TASK_TYPES) {
    const patch = override[type]
    if (!patch) continue

    const base = out[type]
    const merged: HarnessEntry = { ...base }
    if (patch.role !== undefined) merged.role = patch.role
    if (patch.tier !== undefined && isValidTier(patch.tier)) merged.tier = patch.tier
    // cli/model: nenhum builtin os define, então `undefined` no patch (chave apagada na UI)
    // já significa "volta ao padrão = usa o do agente". CLI fora de KNOWN_CLIS é ignorado.
    if (patch.cli !== undefined && isValidCli(patch.cli)) merged.cli = patch.cli
    if (patch.model !== undefined && patch.model !== '') merged.model = patch.model
    if (patch.effortFloor !== undefined && isValidEffort(patch.effortFloor)) merged.effortFloor = patch.effortFloor
    if (patch.effortCeil !== undefined && isValidEffort(patch.effortCeil)) merged.effortCeil = patch.effortCeil
    if (patch.skills !== undefined) merged.skills = patch.skills
    if (patch.gates !== undefined) merged.gates = patch.gates
    if (patch.briefingProfile !== undefined) merged.briefingProfile = { ...base.briefingProfile, ...patch.briefingProfile }
    out[type] = merged
  }
  return out
}
