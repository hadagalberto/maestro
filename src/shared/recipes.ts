// F8 §4.1 — modelo puro (main+renderer) de Receitas + Cron.
// Roles canônicos e Mission.mode são decisões provisórias compartilhadas com F2/F3.

import type { AgentRole } from './types'
import type { MissionMode, MissionStatus } from './missions'

export interface RecipeRosterEntry {
  role: AgentRole
  profileId?: string     // id concreto no catálogo do usuário (receitas salvas)
  profileHint?: string   // builtins: casa com id/command do perfil (ex.: 'claude'); wizard/cron resolve
  name?: string          // apelido no squad (ex.: 'auditor-auth')
}

export interface RecipeIntakeField {
  id: string             // chave estável (ex.: 'publico-alvo')
  label: string          // pergunta em PT-BR
  value?: string         // pré-preenchido pela receita (autofill); ausente = delta do usuário
  required?: boolean     // default true
}

export interface RecipeGate { id: string; label: string; afterPhase?: string }

export interface Recipe {
  id: string
  name: string
  description?: string
  mode: MissionMode
  roster: RecipeRosterEntry[]
  intake: RecipeIntakeField[]
  gates: RecipeGate[]
  builtin?: boolean               // true só nas embutidas; nunca persistido em disco
  createdAt: number
  updatedAt: number
}

// Input aceito por RecipesStore.save / recipe_save (espelha recipeInputSchema em schemas.ts,
// definido separadamente — mesmo padrão de missions.ts vs schemas.ts, sem import cruzado).
export interface RecipeInput {
  id?: string
  name: string
  description?: string
  mode: MissionMode
  roster: RecipeRosterEntry[]
  intake: RecipeIntakeField[]
  gates: RecipeGate[]
}

export type CronSkipReason = 'project-closed' | 'untrusted' | 'overlap'
export interface CronRun { at: number; ok: boolean; missionId?: string; error?: string; skipped?: CronSkipReason }

// NOVO nesta fase — a F2 NÃO define este tipo: o canal `mission:create` dela recebe
// { name, mode, intake, useWorktree } (missionCreateArgs), sem roster. Este é o input do
// MissionRunner (4.8); nome/campos são decisão provisória a coordenar com F2/F4.
export interface MissionStartInput {
  name: string
  mode: MissionMode
  intake: string
  roster?: RecipeRosterEntry[]   // squad: roster da receita/tool; MissionRunner resolve profileId
  useWorktree?: boolean
  // Canal próprio dos gates da receita (não dobrado no intake — que fica só com a resposta
  // do usuário/materialização; ver MissionWizard.tsx e MissionRunner.buildSquadBriefing).
  gates?: RecipeGate[]
}

export type CronAction =
  | { kind: 'recipe'; recipeId: string; intakeOverrides?: Record<string, string> }
  | { kind: 'mission'; missionInput: MissionStartInput }   // tipo NOVO desta fase — a F2 não o define

export interface CronJob {
  id: string
  name: string
  schedule: string       // expressão cron de 5 campos (validada no main pelo CronDriver)
  action: CronAction
  projectRoot: string    // projeto onde a missão roda (capturado na criação)
  enabled: boolean
  lastRun?: CronRun
  createdAt: number
}

export type { MissionStatus }

/**
 * Puro, testável: junta intake da receita + overrides num texto de intake da missão.
 * Campo required (default true) sem value nem override → falha com os ids faltando
 * (cron falha o disparo; wizard bloqueia avanço e pede o delta).
 */
export function materializeIntake(
  recipe: Recipe,
  overrides?: Record<string, string>,
): { ok: true; intake: string } | { ok: false; missing: string[] } {
  const missing: string[] = []
  const lines: string[] = []
  for (const field of recipe.intake) {
    const raw = overrides?.[field.id] ?? field.value
    const value = raw?.trim()
    const required = field.required !== false
    if (!value) {
      if (required) missing.push(field.id)
      continue
    }
    lines.push(`${field.label}: ${value}`)
  }
  if (missing.length > 0) return { ok: false, missing }
  return { ok: true, intake: lines.join('\n') }
}
