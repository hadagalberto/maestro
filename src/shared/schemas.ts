import { z } from 'zod'
import { TASK_TYPES, COMPLEXITIES } from './taskTypes'

// Roles canônicos e effort (F3) — reusados por profile, pane e pty:create.
export const agentRoleSchema = z.enum(['orchestrator', 'executor', 'scout', 'reviewer'])
export const effortSchema = z.enum(['minimal', 'low', 'medium', 'high', 'xhigh'])
// F8 (Harness automático) — tipo de tarefa/complexidade (design §2, §4.3). Mesmo molde de
// classifyWithLlm.ts (z.enum a partir do array puro de taskTypes.ts).
export const taskTypeSchema = z.enum(TASK_TYPES as [string, ...string[]])
export const complexitySchema = z.enum(COMPLEXITIES as [string, ...string[]])

export const ptyCreate = z.object({
  id: z.string().min(1),
  command: z.string().min(1),
  args: z.array(z.string()).optional(),
  cwd: z.string().min(1),
  env: z.record(z.string(), z.string()).optional(),
  cols: z.number().int().positive(),
  rows: z.number().int().positive(),
  origin: z.enum(['user', 'project']).default('user'),
  projectRoot: z.string().optional(),
  name: z.string().optional(),
  parentId: z.string().optional(),
  role: agentRoleSchema.optional(), // F3: flui renderer → main → AgentTree
  profileId: z.string().optional(), // F5 §4.2: resolve agente (role/skills) no main p/ skillsAugment
}).refine((v) => v.origin !== 'project' || (v.projectRoot != null && v.projectRoot.length > 0), {
  message: 'projectRoot is required when origin is "project"',
  path: ['projectRoot'],
})
export const ptyWrite = z.object({ id: z.string().min(1), data: z.string() })
export const ptyResize = z.object({ id: z.string().min(1), cols: z.number().int().positive(), rows: z.number().int().positive() })
export const ptyKill = z.object({ id: z.string().min(1), keepScrollback: z.boolean().optional() })
const paneConfigSchema = z.object({
  id: z.string().min(1),
  name: z.string(),
  command: z.string().min(1),
  args: z.array(z.string()).optional(),
  cwd: z.string(),
  env: z.record(z.string(), z.string()).optional(),
  color: z.string().optional(),
  profileId: z.string().optional(),
  origin: z.enum(['user', 'project']).optional(),
  projectRoot: z.string().optional(),
  parentId: z.string().optional(),
  autoRestart: z.boolean().optional(),
  hibernated: z.boolean().optional(),
  missionId: z.string().optional(),
  role: agentRoleSchema.optional(), // F3: persiste p/ restore recriar o pane com o mesmo role
  resumeId: z.string().optional(),  // id de sessão do CLI p/ retomar no restore
})
const settingsPatchSchema = z.object({
  fontFamily: z.string(),
  fontSize: z.number(),
  scrollback: z.number(),
  theme: z.enum(['system', 'light', 'dark']),
  taskNotify: z.boolean(),
  queenPort: z.number().int().min(0).max(65535),
  // F5 §4.15: fork/mirror do maestro-registry. '' = "voltar ao default" (tratado no main).
  registryUrl: z.union([z.string().url(), z.literal('')]),
  // F8 (App schema+multi) — fontes do catálogo (MultiRegistry). Aditivo/retrocompat: ausente
  // ou vazio → o main cai no singular registryUrl acima (ver registriesConfig.ts). Mutado
  // normalmente via os canais dedicados registries:add/remove/toggle (não via config:set),
  // mas aceito aqui também para permitir patch em lote.
  registries: z.array(z.object({
    id: z.string().min(1),
    name: z.string().min(1),
    url: z.string().min(1),
    enabled: z.boolean(),
  })),
  // F7 §4.13: sem UI de Settings no v1 — configurável via config:set; undefined = ligado.
  telemetry: z.boolean(),
  // F9 (Config Geral): LLM padrão do orquestrador (maestro + default de model em agent_invoke).
  orchestratorModel: z.string(),
  // F9: desliga WebGL do terminal + animações de fundo (máquinas fracas/sem GPU).
  lowGpu: z.boolean(),
  // F9 (Providers): metadados dos providers remotos/API — sem key (ver providersSetKeyArgs).
  remoteProviders: z.array(z.object({
    id: z.string().min(1),
    name: z.string().min(1),
    baseUrl: z.string().min(1),
    models: z.array(z.string()),
  })),
  // F8 (Harness automático) — tier → model concreto, por CLI. Aditivo/opcional em todos os
  // níveis: chave de CLI ausente ou tier ausente = sem override (ver types.ts).
  modelTiers: z.record(
    z.string(),
    z.object({ barato: z.string(), medio: z.string(), forte: z.string() }).partial(),
  ),
  // F8 (Harness automático) — liga classificação automática + escolhe classificador.
  autoHarness: z.object({
    enabled: z.boolean(),
    classifier: z.enum(['heuristica', 'llm']),
  }).partial(),
  // F8 (Harness automático) — override do usuário da tabela tipo→harness (Settings, H6).
  // Aditivo: tipo ausente ou campo ausente = usa o builtin (ver harnessTable.effectiveHarness,
  // que faz o merge raso campo a campo e ignora valor fora do enum — config podre não quebra).
  // z.partialRecord (não z.record): com chave enum, z.record exige TODAS as chaves presentes —
  // partialRecord é o que torna cada tipo opcional (zod v4).
  harnessOverride: z.partialRecord(
    taskTypeSchema,
    z.object({
      role: agentRoleSchema,
      tier: z.enum(['barato', 'medio', 'forte']),
      // CLI/model forçados por tipo (tela "Harness por tipo de task"). Ausentes = usa o
      // CLI do profile do agente e resolve o modelo por tier→modelTiers.
      cli: z.enum(['claude', 'codex', 'gemini', 'antigravity', 'opencode', 'amp']),
      model: z.string(),
      effortFloor: effortSchema,
      effortCeil: effortSchema,
      skills: z.array(z.string()),
      gates: z.array(z.object({ id: z.string(), label: z.string(), afterPhase: z.string().optional() })),
      briefingProfile: z.object({
        verificacao: z.string(),
        entregavel: z.string(),
        enfase: z.string(),
      }).partial(),
    }).partial(),
  ),
}).partial()
export const configSet = z.object({
  patch: z.object({
    panes: z.array(paneConfigSchema).optional(),
    settings: settingsPatchSchema.optional(),
  }),
})
// ids de scrollback: whitelist estrita (defesa em profundidade — o store da F0
// também valida). Os ids reais são crypto.randomUUID().
const scrollbackId = z.string().regex(/^[a-zA-Z0-9-]{1,64}$/)
export const scrollbackSave = z.object({ id: scrollbackId, data: z.string() })
export const scrollbackLoad = z.object({ id: scrollbackId })
export const shellOpen = z.object({ url: z.url({ protocol: /^https?$/ }) })

export const profileEntrySchema = z.object({
  name: z.string().optional(),
  command: z.string().min(1),
  args: z.array(z.string()).default([]),
  cwd: z.string().optional(),
  env: z.record(z.string(), z.string()).optional(),
  autoStart: z.boolean().default(false),
  color: z.string().optional(),
  disabled: z.boolean().optional(),
  autoRestart: z.boolean().optional(),
  yolo: z.boolean().optional(),
  discuss: z.object({
    argsTemplate: z.array(z.string()),
    systemArgsTemplate: z.array(z.string()).optional(),
    stdin: z.boolean().optional(),
    captureMode: z.enum(['pipe', 'pty']).optional(),
    timeoutMs: z.number().int().positive().optional(),
  }).optional(),
  role: agentRoleSchema.optional(),
  model: z.string().optional(),
  effort: effortSchema.optional(),
  skills: z.array(z.string()).optional(),
})
// v1: profiles obrigatório via superRefine; v2: agents: é alias de profiles.
// Campos novos (role/model/effort/skills) são aceitos em qualquer version (opcionais).
export const maestroConfigSchema = z.object({
  version: z.union([z.literal(1), z.literal(2)]),
  defaultProfile: z.string().optional(),
  profiles: z.record(z.string(), profileEntrySchema).optional(),
  agents: z.record(z.string(), profileEntrySchema).optional(), // v2: alias de profiles
}).superRefine((v, ctx) => {
  if (v.profiles && v.agents) {
    ctx.addIssue({ code: 'custom', path: ['agents'], message: 'use profiles: OU agents:, não ambos' })
  }
  if (!v.profiles && !v.agents) {
    ctx.addIssue({ code: 'custom', path: ['profiles'], message: 'profiles: (v1) ou agents: (v2) é obrigatório' })
  }
  if (v.version === 1 && v.agents) {
    ctx.addIssue({ code: 'custom', path: ['agents'], message: 'agents: requer version: 2' })
  }
})

export const openPath = z.object({ path: z.string().min(1) })
export const setGlobalProfiles = z.object({ profiles: z.record(z.string(), profileEntrySchema) })
export const trustPath = z.object({ path: z.string().min(1) })

export const summaryCardSchema = z.object({
  kind: z.enum(['decision', 'ideas', 'verdict', 'plan', 'status', 'note']),
  title: z.string(),
  body: z.string(),
  dissents: z.array(z.string()).optional(),
  actions: z.array(z.object({ owner: z.string().optional(), task: z.string() })).optional(),
})

export const discussionInput = z.object({
  topic: z.string().min(1),
  templateKind: z.enum(['decision', 'brainstorm', 'review', 'plan', 'dev-squad', 'custom']),
  orchestratorProfileId: z.string().min(1),
  participantProfileIds: z.array(z.string().min(1)).min(2),
  autonomous: z.boolean(),
})

export const discussionId = z.object({ id: z.string().min(1) })
export const discussionApprove = z.object({ id: z.string().min(1), approve: z.boolean() })

export const gitDiffArgs = z.object({ file: z.string().min(1), staged: z.boolean() })
export const gitFileArg = z.object({ file: z.string().min(1) })
export const gitCommitArgs = z.object({ message: z.string().min(1) })
export const gitPrArgs = z.object({ title: z.string().min(1), body: z.string() })

export const filesSearchArgs = z.object({ query: z.string(), opts: z.object({ regex: z.boolean(), caseSensitive: z.boolean(), wholeWord: z.boolean() }) })
export const filesReadArgs = z.object({ path: z.string().min(1) })

export const pinCreateArgs = z.object({ text: z.string().min(1), terminalId: z.string().optional() })
export const pinUpdateArgs = z.object({ id: z.string().min(1), text: z.string().min(1) })
export const pinDoneArgs = z.object({ id: z.string().min(1), done: z.boolean() })
export const pinIdArgs = z.object({ id: z.string().min(1) })
// F6 §4.6 — memória compartilhada (OverMemory-like); author fixado em 'user' no ipcRouter.
export const memoryWriteArgs = z.object({
  text: z.string().min(1).max(2000),
  tags: z.array(z.string().min(1).max(32)).max(8).optional(),
})
export const memoryDeleteArgs = z.object({ id: z.string().min(1) })
export const notesSetArgs = z.object({ notes: z.string() })
export const notesAppendArgs = z.object({ chunk: z.string() })
export const appNotifyArgs = z.object({ title: z.string(), body: z.string(), paneId: z.string().optional() })

export const missionRosterEntrySchema = z.object({
  agent: z.string().min(1),
  profileId: z.string().min(1),
  role: agentRoleSchema,
})
export const missionCreateArgs = z.object({
  name: z.string().min(1),
  mode: z.enum(['free', 'squad']),
  intake: z.string(),
  useWorktree: z.boolean(),
  roster: z.array(missionRosterEntrySchema).optional(),
  maestroProfileId: z.string().optional(),
})
export const missionStatusArgs = z.object({
  id: z.string().min(1),
  status: z.enum(['draft', 'running', 'gate', 'done', 'archived']),
})
export const missionArchiveArgs = z.object({
  id: z.string().min(1),
  force: z.boolean().optional(),
})
export const missionAttachArgs = z.object({
  missionId: z.string().min(1),
  paneId: z.string().min(1),
})
export const tasksListArgs = z.object({
  missionId: z.string().optional(),
})

// F4 §4.5 — schema ESTRITO do handoff (validado no handler, não no inputSchema MCP).
// As mensagens em PT-BR viram a lista de refação quando o worker entrega inválido.
export const handoffPayloadSchema = z.object({
  status: z.enum(['done', 'blocked', 'partial']),
  summary: z.string().min(20, 'resuma a entrega em ao menos 20 caracteres').max(4_000),
  artifacts: z.array(z.object({
    path: z.string().max(1_000).optional(),
    description: z.string().min(1, 'descreva o artefato').max(2_000),
  })).min(1, 'liste ao menos 1 artefato (arquivo tocado, decisão, doc)').max(50),
  details: z.string().max(20_000).optional(),
  nextSteps: z.array(z.string().max(500)).max(20).optional(),
  keepPane: z.boolean().optional(),
})

// F4 §4.11 — decisão humana do gate (IPC mission:gate).
export const missionGateArgs = z.object({
  id: z.string().min(1),
  approve: z.boolean(),
  note: z.string().optional(),
})
// F4 — feed de handoffs no TasksPanel.
export const handoffsListArgs = z.object({
  missionId: z.string().optional(),
  limit: z.number().int().positive().max(50).optional(),
})
// F4 §4.12 — injeta preâmbulo/intake no PTY do maestro após o spawn pelo wizard.
export const missionInjectBriefingArgs = z.object({
  paneId: z.string().min(1),
  briefing: z.string().min(1),
})

// F8 §4.3 — receitas (presets de missão) + cron (agendamento recorrente).
export const recipeRosterEntrySchema = z.object({
  role: agentRoleSchema,
  profileId: z.string().min(1).optional(),
  profileHint: z.string().min(1).optional(),
  name: z.string().optional(),
})
export const recipeIntakeFieldSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  value: z.string().optional(),
  required: z.boolean().optional(),
})
export const recipeGateSchema = z.object({ id: z.string().min(1), label: z.string().min(1), afterPhase: z.string().optional() })
export const recipeInputSchema = z.object({
  id: z.string().min(1).optional(),               // ausente → randomUUID no store
  name: z.string().min(1),
  description: z.string().optional(),
  mode: z.enum(['free', 'squad']),
  roster: z.array(recipeRosterEntrySchema).min(1),
  intake: z.array(recipeIntakeFieldSchema).default([]),
  gates: z.array(recipeGateSchema).default([]),
}).refine((r) => r.mode !== 'squad' || r.roster.filter((e) => e.role === 'orchestrator').length === 1,
  { message: 'receita squad exige exatamente 1 orchestrator no roster', path: ['roster'] })

// NOVO nesta fase (a F2 define só missionCreateArgs, sem roster): espelho zod do MissionStartInput (4.1)
export const missionStartSchema = z.object({
  name: z.string().min(1),
  mode: z.enum(['free', 'squad']),
  intake: z.string(),
  roster: z.array(recipeRosterEntrySchema).optional(),
  useWorktree: z.boolean().optional(),
  gates: z.array(recipeGateSchema).optional(),
})
export const cronActionSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('recipe'), recipeId: z.string().min(1), intakeOverrides: z.record(z.string(), z.string()).optional() }),
  z.object({ kind: z.literal('mission'), missionInput: missionStartSchema }),   // schema NOVO desta fase — não existe na F2
])
export const cronCreateArgs = z.object({ name: z.string().min(1), schedule: z.string().min(1), action: cronActionSchema })
export const recipeSaveArgs = z.object({ recipe: recipeInputSchema })
export const recipeIdArgs = z.object({ id: z.string().min(1) })
export const cronIdArgs = z.object({ id: z.string().min(1) })
export const cronEnableArgs = z.object({ id: z.string().min(1), enabled: z.boolean() })

// F5 §4.2 — skills instaladas + catálogo (marketplace OSS).
export const skillCliSchema = z.enum(['claude', 'codex', 'gemini'])
export const skillsUninstallArgs = z.object({ id: z.string().min(1), cli: skillCliSchema })
export const catalogSearchArgs = z.object({ query: z.string(), cli: skillCliSchema.optional() })
export const catalogInstallArgs = z.object({ id: z.string().min(1), cli: skillCliSchema })

// core (marketplace unificado): item pode ser skill/agent/hook/mcp. Ausente no JSON de
// origem → 'skill' (retrocompat total com index.json da F5, que não tinha este campo).
// F8 (MCP install) — 'mcp' agora tem instalador (ver installByType.ts) — merge no config
// MCP do CLI alvo (claude/gemini JSON; codex TOML, só stdio).
export const catalogItemTypeSchema = z.enum(['skill', 'agent', 'hook', 'mcp', 'recipe'])
// core (Packs) — uninstall de agent/hook pela UI (skill segue via skills:uninstall/scanner).
// `type` vem do item do catálogo (não é opcional aqui: sem ele installByType não sabe rotear).
export const catalogUninstallArgs = z.object({ id: z.string().min(1), type: catalogItemTypeSchema, cli: skillCliSchema })
export const catalogItemSchema = z.object({
  id: z.string().min(1).regex(/^[a-z0-9][a-z0-9-]*$/),
  name: z.string().min(1),
  description: z.string(),
  version: z.string(),
  tags: z.array(z.string()).default([]),
  clis: z.array(skillCliSchema).min(1),
  dir: z.string().min(1),
  files: z.array(z.string().min(1)).min(1).max(20),
  sha256: z.record(z.string(), z.string()).optional(),
  type: catalogItemTypeSchema.default('skill'),
  // F8 — atribuição/licença, opcionais (retrocompat: index.json sem estes campos continua
  // válido). Ver CatalogItem em shared/skills.ts.
  license: z.string().min(1).optional(),
  source: z.string().min(1).optional(),
  author: z.string().min(1).optional(),
})
// F8 §1 — parse TOLERANTE do índice: um item que falhe catalogItemSchema (type desconhecido,
// campo obrigatório ausente, id fora do regex etc.) é PULADO com warn em vez de derrubar o
// índice inteiro. Motivação (risco #4 do design doc): uma fonte de terceiro malformada, ou
// uma extensão de tipo futura que este app ainda não conhece, não deve impedir os demais
// itens (válidos) de aparecerem no Marketplace. catalogItemSchema em si continua ESTRITO por
// item (ver schemas.test.ts "rejeita type desconhecido") — só o nível do índice filtra.
function dropInvalidItems(raw: unknown): unknown {
  if (raw == null || typeof raw !== 'object' || Array.isArray(raw)) return raw
  const obj = raw as Record<string, unknown>
  if (!Array.isArray(obj.items)) return raw
  const items = obj.items.filter((it) => {
    const parsed = catalogItemSchema.safeParse(it)
    if (!parsed.success) {
      const idHint = it != null && typeof it === 'object' && typeof (it as Record<string, unknown>).id === 'string'
        ? (it as Record<string, unknown>).id
        : '(sem id)'
      // eslint-disable-next-line no-console
      console.warn(`[catalog] item "${idHint}" inválido ou de tipo desconhecido — pulado do índice: ${parsed.error.issues[0]?.message ?? 'erro de schema'}`)
      return false
    }
    return true
  })
  return { ...obj, items }
}
export const catalogIndexSchema = z.preprocess(dropInvalidItems, z.object({
  version: z.literal(1),
  updatedAt: z.string(),
  items: z.array(catalogItemSchema),
}))

// Catálogos READ-ONLY — validação do kind pedido (evita ler fora do inventário conhecido).
export const catalogInventoryArgs = z.object({ kind: z.enum(['mcps', 'hooks', 'rules', 'tools', 'plugins']) })

// F8 — CRUD das fontes do catálogo (aba Fontes do MarketplacePanel). registries:list não
// tem args (molde recipes:list/cron:list, fora do schemaByChannel).
export const registriesAddArgs = z.object({ name: z.string().min(1), url: z.string().min(1) })
export const registriesIdArgs = z.object({ id: z.string().min(1) })
export const registriesToggleArgs = z.object({ id: z.string().min(1), enabled: z.boolean() })

// F9 — Providers (CLIs detectados + remotos/API). addRemote não aceita key (F9 §2: a key
// nunca acompanha os metadados — setKey é uma chamada separada, guardada via safeStorage).
export const providersAddRemoteArgs = z.object({
  name: z.string().min(1),
  baseUrl: z.url(),
  models: z.array(z.string().min(1)).min(1),
})
export const providersIdArgs = z.object({ id: z.string().min(1) })
export const providersSetKeyArgs = z.object({ id: z.string().min(1), key: z.string().min(1) })

// Mídia — geração de imagem/vídeo/voz (molde Overclock: flag de habilitado + key cifrada
// via safeStorage, nunca em texto plano). setKey/clearKey seguem o molde de providersSetKeyArgs.
export const mediaProviderIdSchema = z.enum(['imageGoogle', 'imageOpenai', 'videoReplicate', 'audioElevenlabs'])
export const mediaProviderIdArgs = z.object({ id: mediaProviderIdSchema })
export const mediaSetEnabledArgs = z.object({ id: mediaProviderIdSchema, enabled: z.boolean() })
export const mediaSetKeyArgs = z.object({ id: mediaProviderIdSchema, key: z.string().min(1) })

// HISTÓRICO — filtros de history:tokenUsage/history:activity (ver @shared/history).
export const historyTokenUsageArgs = z.object({
  missionId: z.string().optional(),
  agentName: z.string().optional(),
  model: z.string().optional(),
  sinceMs: z.number().int().nonnegative().optional(),
  limit: z.number().int().positive().max(2000).optional(),
})
export const activityCategorySchema = z.enum(['agent', 'handoff', 'mission', 'pane', 'system'])
export const activityLevelSchema = z.enum(['info', 'warn', 'error'])
export const historyActivityArgs = z.object({
  category: activityCategorySchema.optional(),
  level: activityLevelSchema.optional(),
  missionId: z.string().optional(),
  limit: z.number().int().positive().max(2000).optional(),
})

export const schemaByChannel = {
  'pty:create': ptyCreate,
  'pty:write': ptyWrite,
  'pty:resize': ptyResize,
  'pty:kill': ptyKill,
  'config:set': configSet,
  'scrollback:save': scrollbackSave,
  'scrollback:load': scrollbackLoad,
  'shell:openExternal': shellOpen,
  'project:openPath': openPath,
  'profiles:setGlobal': setGlobalProfiles,
  'maestro:scaffold': trustPath,
  'trust:get': trustPath,
  'trust:grant': trustPath,
  'trust:grantParent': trustPath,
  'trust:revoke': trustPath,
  'discussion:start': discussionInput,
  'discussion:get': discussionId,
  'discussion:abort': discussionId,
  'discussion:delete': discussionId,
  'discussion:approve': discussionApprove,
  'git:diff': gitDiffArgs,
  'git:stage': gitFileArg,
  'git:unstage': gitFileArg,
  'git:commit': gitCommitArgs,
  'git:createPR': gitPrArgs,
  'files:search': filesSearchArgs,
  'files:read': filesReadArgs,
  'pins:create': pinCreateArgs,
  'pins:update': pinUpdateArgs,
  'pins:setDone': pinDoneArgs,
  'pins:delete': pinIdArgs,
  'memory:write': memoryWriteArgs,
  'memory:delete': memoryDeleteArgs,
  'notes:set': notesSetArgs,
  'notes:append': notesAppendArgs,
  'app:notify': appNotifyArgs,
  'mission:create': missionCreateArgs,
  'mission:setStatus': missionStatusArgs,
  'mission:archive': missionArchiveArgs,
  'mission:attachPane': missionAttachArgs,
  'mission:gate': missionGateArgs,
  'mission:injectBriefing': missionInjectBriefingArgs,
  'tasks:list': tasksListArgs,
  'handoffs:list': handoffsListArgs,
  'skills:uninstall': skillsUninstallArgs,
  'catalog:search': catalogSearchArgs,
  'catalog:install': catalogInstallArgs,
  'catalog:uninstall': catalogUninstallArgs,
  'recipes:save': recipeSaveArgs,
  'recipes:delete': recipeIdArgs,
  'cron:create': cronCreateArgs,
  'cron:delete': cronIdArgs,
  'cron:setEnabled': cronEnableArgs,
  'cron:runNow': cronIdArgs,
  'catalog:inventory': catalogInventoryArgs,
  'registries:add': registriesAddArgs,
  'registries:remove': registriesIdArgs,
  'registries:toggle': registriesToggleArgs,
  'providers:addRemote': providersAddRemoteArgs,
  'providers:removeRemote': providersIdArgs,
  'providers:setKey': providersSetKeyArgs,
  'providers:clearKey': providersIdArgs,
  'providers:testRemote': providersIdArgs,
  'media:setEnabled': mediaSetEnabledArgs,
  'media:setKey': mediaSetKeyArgs,
  'media:clearKey': mediaProviderIdArgs,
  'history:tokenUsage': historyTokenUsageArgs,
  'history:activity': historyActivityArgs,
} as const
