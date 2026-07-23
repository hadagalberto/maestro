// Módulo puro main+renderer (F3 §4.3): roles canônicos, matriz role→tools da Queen
// e resolução do harness (roster > invocação > default).

import type { AgentRole, EffortLevel } from './types'

export interface HarnessOverride {
  model?: string
  effort?: EffortLevel
}

export interface ResolvedHarness {
  role?: AgentRole
  model?: string
  effort?: EffortLevel
}

/** roster > invocação > default, campo a campo.
 *  role NUNCA é sobrescrito por invocação/roster — identidade do agente. */
export function resolveHarness(
  defaults: ResolvedHarness,
  invocation?: HarnessOverride,
  roster?: HarnessOverride,
): ResolvedHarness {
  return {
    role: defaults.role,
    model: roster?.model ?? invocation?.model ?? defaults.model,
    effort: roster?.effort ?? invocation?.effort ?? defaults.effort,
  }
}

// Matriz role→tools (decisão provisória F3). Tools futuras declaram sua linha ao nascer.
// Leitura: orchestrator = coordenação plena; executor = trabalha sem spawn/kill;
// scout = read-only + mensageria; reviewer = scout + anotar veredito.
const ALL_ROLES: readonly AgentRole[] = ['orchestrator', 'executor', 'scout', 'reviewer']
const NO_SCOUT: readonly AgentRole[] = ['orchestrator', 'executor', 'reviewer']
const ORCH_EXEC: readonly AgentRole[] = ['orchestrator', 'executor']
const ORCH_ONLY: readonly AgentRole[] = ['orchestrator']

/** Tool → roles que a recebem. Fonte única da matriz; toolsForRole deriva os Sets. */
export const ROLE_TOOL_MATRIX: Readonly<Record<string, readonly AgentRole[]>> = {
  // leitura / info / mensageria — todos
  list_terminals: ALL_ROLES,
  read_terminal: ALL_ROLES,
  list_profiles: ALL_ROLES,
  list_agents: ALL_ROLES,
  await_agent: ALL_ROLES,
  project_info: ALL_ROLES,
  notify: ALL_ROLES,
  send_message: ALL_ROLES,
  read_inbox: ALL_ROLES,
  get_discussion: ALL_ROLES,
  list_discussions: ALL_ROLES,
  list_pins: ALL_ROLES,
  get_notes: ALL_ROLES,
  task_list: ALL_ROLES,
  // memória compartilhada (F6) — leitura é dado, todos; escrita segue a classe de create_pin.
  memory_read: ALL_ROLES,

  // coordenação — só orchestrator
  spawn_terminal: ORCH_ONLY,
  spawn_sub_agent: ORCH_ONLY,
  kill_terminal: ORCH_ONLY,
  write_terminal: ORCH_ONLY,
  start_discussion: ORCH_ONLY,
  task_create: ORCH_ONLY,
  // missões (F2) — lifecycle é coordenação; tools futuras declaram linha ao nascer
  mission_create: ORCH_ONLY,
  mission_set_status: ORCH_ONLY,
  // squad (F4) — handoff_* são de qualquer worker. agent_invoke NÃO entra na matriz:
  // é registrada fora dela, gated por identidade de pane + role orchestrator (§4.9), pois
  // uma sessão sem pane (allow=null) receberia todas as tools da matriz indevidamente.
  handoff_submit: ALL_ROLES,
  handoff_list: ALL_ROLES,

  // skills/catálogo (F5) — busca é leitura (todos); instalar escreve arquivos no CLI
  // alvo (mutação pesada, mesma classe de update_pin/set_notes — sem scout/reviewer).
  catalog_search: ALL_ROLES,
  catalog_install: ORCH_EXEC,

  // receitas/cron (F8) — list/get são leitura (todos); recipe_save persiste um preset
  // global (mutação pesada, mesma classe de catalog_install/update_pin — sem scout/reviewer);
  // cron_create/delete criam/removem execução recorrente no projeto — só orchestrator
  // (mesma classe de spawn_terminal/mission_create).
  recipe_list: ALL_ROLES,
  recipe_get: ALL_ROLES,
  recipe_save: ORCH_EXEC,
  cron_list: ALL_ROLES,
  cron_create: ORCH_ONLY,
  cron_delete: ORCH_ONLY,

  // mutações leves — sem scout
  create_pin: NO_SCOUT,
  set_pin_done: NO_SCOUT,
  append_notes: NO_SCOUT,
  task_update: NO_SCOUT,
  memory_write: NO_SCOUT,

  // mutações pesadas — orchestrator + executor
  update_pin: ORCH_EXEC,
  delete_pin: ORCH_EXEC,
  set_notes: ORCH_EXEC,

  // mídia (geração de imagem/vídeo/voz) — custo real + escrita de artefato no workspace,
  // mesma classe de catalog_install/recipe_save (sem scout/reviewer); listar habilitados
  // é leitura (todos), mesma classe de recipe_list/cron_list.
  image_generate: ORCH_EXEC,
  video_generate: ORCH_EXEC,
  audio_generate: ORCH_EXEC,
  media_providers: ALL_ROLES,
}

function buildRoleSets(): Record<AgentRole, ReadonlySet<string>> {
  const sets: Record<AgentRole, Set<string>> = {
    orchestrator: new Set(),
    executor: new Set(),
    scout: new Set(),
    reviewer: new Set(),
  }
  for (const [tool, roles] of Object.entries(ROLE_TOOL_MATRIX)) {
    for (const role of roles) sets[role].add(tool)
  }
  return sets
}

const ROLE_TOOLS: Record<AgentRole, ReadonlySet<string>> = buildRoleSets()

/** null = sem filtro (pane sem role / cliente sem tid). Set = nomes de tools permitidos. */
export function toolsForRole(role: AgentRole | undefined): ReadonlySet<string> | null {
  if (role === undefined) return null
  return ROLE_TOOLS[role]
}

/** União de todos os nomes presentes na matriz (útil p/ validar contra o registro real). */
export function matrixToolNames(): ReadonlySet<string> {
  return new Set(Object.keys(ROLE_TOOL_MATRIX))
}
