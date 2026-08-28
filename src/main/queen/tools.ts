import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import type { Mailbox } from './mailbox'
import type { RendererBridge } from './rendererBridge'
import type { Discussion } from '@shared/discussion/types'
import type { AgentRole, EffortLevel, ProfileEntry } from '@shared/types'
import type { AgentTree } from './agentTree'
import type { PinsStore } from '../pins/pinsStore'
import type { MemoryStore } from '../memory/memoryStore'
import type { MissionStore } from '../missions/missionStore'
import type { WorktreeService } from '../git/worktreeService'
import type { HandoffStore } from './handoffStore'
import type { SquadRuntime } from './squadRuntime'
import type { WakeWriter } from './wake'
import type { BriefingInjector } from './briefing'
import type { QueenCaller } from '@shared/queen'
import { toolsForRole } from '@shared/agents'
import { relevantFacts, renderMemoryBlock } from '../memory/relevance'
import { effortSchema, handoffPayloadSchema, skillCliSchema, recipeInputSchema, missionStartSchema, taskTypeSchema, complexitySchema } from '@shared/schemas'
// F8 (Harness automático) — classificação determinística do briefing cru + tabela tipo→harness
// + pipeline de effort + template de briefing (§3.4 ponto 1 do design). Tudo puro/shared.
import { classify, type Classification } from '@shared/taskClassifier'
import type { Complexity, TaskTag, TaskType } from '@shared/taskTypes'
import { effectiveHarness, tierModel, type HarnessEntryOverride, type ModelTiers } from '@shared/harnessTable'
import type { CliId } from '@shared/providers'
import { effortFor } from '@shared/effortPolicy'
import { buildBriefing } from '@shared/briefingTemplate'
import { cliKind } from '../mcp/inject'
import type { SkillCli, CatalogSearchResult } from '@shared/skills'
import type { RecipesStore } from '../recipes/recipesStore'
import type { CronService } from '../cron/cronService'
import type { CronAction, MissionStartInput, RecipeInput } from '@shared/recipes'
import type { MediaModality, MediaProviderId, MediaProviderView } from '@shared/media'
import { generateImage, generateAudio, generateVideo } from '../media/providers'
import { join } from 'node:path'
import type { ActivityInput } from '../history/activityLog'

export interface QueenToolDeps {
  discussionRunner: { start(a: { topic: string; templateKind: Discussion['templateKind']; orchestratorProfileId: string; participantProfileIds: string[]; autonomous: boolean }): Promise<{ id: string }> }
  discussionStore: { list(): Discussion[]; get(id: string): Discussion | null }
  effectiveEntries: () => Record<string, ProfileEntry>
  currentProject: () => string | null
  isTrusted: (root: string) => boolean
  mailbox: Mailbox
  bridge: Pick<RendererBridge, 'request'>
  notify: (title: string, body: string) => void
  agentTree: AgentTree
  pins: PinsStore
  onPinsChanged: () => void
  // --- F6 (memória compartilhada) ---
  memory: MemoryStore
  onMemoryChanged: () => void
  missions: MissionStore
  worktrees: Pick<WorktreeService, 'add' | 'remove' | 'list' | 'prune'>
  onMissionsChanged: () => void
  /** Nó vivo sem role → undefined (sem filtro). Não distingue nó ausente — use hasTerminal. */
  roleOf: (terminalId: string) => AgentRole | undefined
  /** true se o terminal existe no AgentTree (distingue nó ausente do tri-estado). */
  hasTerminal: (terminalId: string) => boolean
  // --- F4 (squad mode / handoffs) ---
  handoffs: HandoffStore
  squad: SquadRuntime
  wake: WakeWriter
  briefing: BriefingInjector
  /** index.ts: agentTree.roleOf(id) ?? null. */
  paneRole: (terminalId: string) => AgentRole | null
  /** index.ts: varre MissionStore.list(root) por paneIds.includes(id). */
  missionOf: (terminalId: string) => string | null
  /** nome → roster da missão; fallback catálogo de agentes. */
  resolveAgent: (name: string, missionId: string | null) => { profileId: string; agentName: string } | null
  /** push 'handoffs:changed' (padrão pins:changed). */
  onHandoffsChanged: () => void
  // --- F5 (skills + catálogo) ---
  catalog: {
    search: (query: string, cli?: SkillCli) => Promise<CatalogSearchResult[]>
    install: (id: string, cli: SkillCli) => Promise<{ path: string }>
  }
  // --- F8 (receitas + cron) ---
  recipes: Pick<RecipesStore, 'list' | 'get' | 'save'>
  cron: Pick<CronService, 'create' | 'list' | 'delete'>
  onRecipesChanged: () => void
  onCronChanged: () => void
  // --- F9 (Config Geral) ---
  /** settings.orchestratorModel — fallback de `model` em agent_invoke quando nem a invocação
   *  nem o profile do worker especificam um (opcional; ausente = sem fallback, retrocompat). */
  defaultModel?: () => string | undefined
  // --- F8 (Harness automático) --- ausente/enabled:false → agent_invoke se comporta
  // exatamente como hoje (nenhum degrau novo entra na cadeia de model/effort/briefing).
  autoHarness?: () => {
    enabled?: boolean
    modelTiers?: ModelTiers
    override?: Partial<Record<TaskType, HarnessEntryOverride>>
  }
  // --- Mídia (geração de imagem/vídeo/voz) — key fica no main via safeStorage (KeyStore),
  // NUNCA em texto plano, NUNCA exposta a esta camada além do reveal() pontual pra montar a
  // chamada HTTP (nunca repassada em json()/log). Ver MediaProvidersStore.
  media: {
    list: () => MediaProviderView[]
    isReady: (id: MediaProviderId) => boolean
    reveal: (id: MediaProviderId) => string | null
    defaultFor: (modality: MediaModality) => MediaProviderId | null
  }
  // --- HISTÓRICO (log de atividade) — agent_invoke/handoff_submit/mission_set_status são
  // pontos de ciclo de vida que já existiam; só passamos a registrar. Grava + emite
  // history:changed (mesmo objeto usado no ipcRouter — ver index.ts).
  history: { logActivity: (input: ActivityInput) => void }
}

type ToolResult = { content: { type: 'text'; text: string }[]; isError?: boolean }
type Handler = (args: Record<string, unknown>) => Promise<ToolResult> | ToolResult
const ok = (text: string): ToolResult => ({ content: [{ type: 'text', text }] })
const err = (text: string): ToolResult => ({ content: [{ type: 'text', text }], isError: true })
const json = (v: unknown): ToolResult => ok(JSON.stringify(v))

// F8 (Harness automático) §3.4 ponto 1 — heurística "briefing pelado": sem nenhum cabeçalho
// markdown (## bloco), o texto não segue a estrutura do template (§6) e vale a pena enriquecer.
// Um briefing já estruturado (pelo maestro, por uma receita, ou por um agente que já usa o
// template) nunca é tocado — a heurística só adiciona estrutura, nunca some com o texto do autor.
const STRUCTURED_BRIEFING = /^#{1,6}\s/m
function looksUnstructured(text: string): boolean {
  return !STRUCTURED_BRIEFING.test(text)
}

/**
 * Decide a classificação usada para resolver harness/briefing em agent_invoke. `taskType`
 * explícito na invocação (o maestro leu a tabela do squadPreamble e já sabe) vence a heurística
 * — fonte 'usuario', confiança 1, sem rodar classify(). `complexity` explícito, com ou sem
 * `taskType`, sobrescreve só o campo complexidade do resultado (heurística ou manual).
 */
function classificationFor(a: Record<string, unknown>, briefingText: string): Classification {
  const manualType = a.taskType as TaskType | undefined
  const manualComplexity = a.complexity as Complexity | undefined
  const base: Classification = manualType
    ? { type: manualType, complexity: 'media', tags: [] as TaskTag[], confidence: 1, signals: [], source: 'usuario' }
    : classify(briefingText)
  return manualComplexity ? { ...base, complexity: manualComplexity } : base
}

/**
 * Registra as tools MCP da Queen.
 * @param caller identidade da sessão derivada do token por-pane (F4). `terminalId:null` =
 *   token puro (sem filtro — retrocompat com config manual/QueenPanel).
 *
 * Tri-estado do role (lido de caller.terminalId):
 * - sem terminalId → sem filtro
 * - terminalId de nó vivo sem role → sem filtro (retrocompat, critério 4)
 * - terminalId de nó AUSENTE → scout (mais restritivo)
 * Não usar `roleOf(tid) ?? 'scout'`: colapsa vivo-sem-role com ausente.
 */
export function registerQueenTools(mcp: McpServer, deps: QueenToolDeps, caller: QueenCaller = { terminalId: null }): Record<string, Handler> {
  const handlers: Record<string, Handler> = {}
  const terminalId = caller.terminalId ?? undefined
  const role = terminalId
    ? (deps.hasTerminal(terminalId) ? deps.roleOf(terminalId) : 'scout')
    : undefined
  const allow = toolsForRole(role)
  const reg = (name: string, def: { title: string; description: string; inputSchema: Record<string, z.ZodTypeAny> }, h: Handler) => {
    if (allow && !allow.has(name)) return
    handlers[name] = h
    mcp.registerTool(name, def, h as never)
  }
  const trusted = (): boolean => { const root = deps.currentProject(); return root == null || deps.isTrusted(root) }
  const trustErr = () => err('workspace not trusted — trust the project in Maestro before running this tool')

  reg('list_terminals', { title: 'List terminals', description: 'List open terminal panes', inputSchema: {} },
    async () => json(await deps.bridge.request('terminals.list', {})))

  reg('spawn_terminal', {
    title: 'Spawn terminal',
    description: 'Open a new terminal pane from a profile id or raw command. Optional model/effort override the agent defaults for this invocation only.',
    inputSchema: {
      profileId: z.string().optional(),
      command: z.string().optional(),
      name: z.string().optional(),
      model: z.string().optional(),
      effort: effortSchema.optional(),
    },
  }, async (a) => {
    if (!trusted()) return trustErr()
    return json(await deps.bridge.request('terminals.spawn', {
      profileId: a.profileId,
      command: a.command,
      name: a.name,
      model: a.model,
      effort: a.effort,
    }))
  })

  reg('kill_terminal', { title: 'Kill terminal', description: 'Close a terminal pane by id', inputSchema: { id: z.string() } },
    async (a) => json(await deps.bridge.request('terminals.kill', { id: a.id })))

  reg('read_terminal', { title: 'Read terminal', description: 'Read recent output of a terminal pane', inputSchema: { id: z.string(), maxChars: z.number().int().positive().optional() } },
    async (a) => ok(String(await deps.bridge.request('terminals.read', { id: a.id, maxChars: a.maxChars }))))

  reg('write_terminal', { title: 'Write terminal', description: 'Write input (e.g. a command) to a terminal pane', inputSchema: { id: z.string(), data: z.string() } },
    async (a) => { if (!trusted()) return trustErr(); return json(await deps.bridge.request('terminals.write', { id: a.id, data: a.data })) })

  reg('list_profiles', { title: 'List profiles', description: 'List available CLI profiles (agents)', inputSchema: {} },
    () => json(Object.entries(deps.effectiveEntries()).map(([id, e]) => ({
      id,
      name: e.name ?? id,
      command: e.command,
      role: e.role,
      model: e.model,
      effort: e.effort,
      skills: e.skills,
    }))))

  reg('start_discussion', { title: 'Start discussion', description: 'Start a multi-agent discussion', inputSchema: { topic: z.string(), templateKind: z.enum(['decision', 'brainstorm', 'review', 'plan', 'dev-squad', 'custom']), orchestratorProfileId: z.string(), participantProfileIds: z.array(z.string()), autonomous: z.boolean().optional() } },
    async (a) => { if (!trusted()) return trustErr(); const r = await deps.discussionRunner.start({ topic: a.topic as string, templateKind: a.templateKind as Discussion['templateKind'], orchestratorProfileId: a.orchestratorProfileId as string, participantProfileIds: a.participantProfileIds as string[], autonomous: (a.autonomous as boolean) ?? true }); return json(r) })

  reg('get_discussion', { title: 'Get discussion', description: 'Get a discussion transcript + cards', inputSchema: { id: z.string() } },
    (a) => { const d = deps.discussionStore.get(a.id as string); return d ? json({ id: d.id, topic: d.topic, status: d.status, transcript: d.transcript.map((t) => ({ role: t.role, text: t.text })), cards: d.cards }) : err('not found') })

  reg('list_discussions', { title: 'List discussions', description: 'List recent discussions', inputSchema: {} },
    () => json(deps.discussionStore.list().map((d) => ({ id: d.id, topic: d.topic, status: d.status }))))

  reg('send_message', { title: 'Send message', description: 'Send a message to another agent', inputSchema: { from: z.string(), to: z.string(), text: z.string() } },
    (a) => json(deps.mailbox.send({ from: a.from as string, to: a.to as string, text: a.text as string })))

  reg('read_inbox', { title: 'Read inbox', description: 'Read messages addressed to an agent', inputSchema: { agent: z.string(), unreadOnly: z.boolean().optional() } },
    (a) => json(deps.mailbox.inbox(a.agent as string, { unreadOnly: a.unreadOnly as boolean, markRead: true })))

  reg('notify', { title: 'Notify', description: 'Show a native notification to the user', inputSchema: { title: z.string(), body: z.string() } },
    (a) => { deps.notify(a.title as string, a.body as string); return ok('notified') })

  reg('project_info', { title: 'Project info', description: 'Current project path and trust status', inputSchema: {} },
    () => { const root = deps.currentProject(); return json({ currentProject: root, trusted: root == null ? true : deps.isTrusted(root) }) })

  reg('spawn_sub_agent', {
    title: 'Spawn sub-agent',
    description: 'Low-level: spawn a child terminal under a parent (subagent tree). For mission/squad work prefer agent_invoke — it injects briefing, registers handoff back to the orchestrator parent, and auto-closes the subagent after delivery. Use this only for ad-hoc children without roster handoff. parentId defaults to your pane when omitted.',
    inputSchema: {
      parentId: z.string().optional(),
      profileId: z.string().optional(),
      command: z.string().optional(),
      name: z.string().optional(),
      model: z.string().optional(),
      effort: effortSchema.optional(),
    },
  }, async (a) => {
    if (!trusted()) return trustErr()
    // Subagente: se a sessão tem pane, o pai padrão é o caller (orquestrador = raiz).
    const parentId = (a.parentId as string | undefined) ?? caller.terminalId ?? undefined
    if (!parentId) return err('parentId obrigatório (ou use token por-pane para default = você)')
    const res = await deps.bridge.request('terminals.spawn', {
      profileId: a.profileId,
      command: a.command,
      name: a.name,
      parentId,
      model: a.model,
      effort: a.effort,
    })
    const id = (res as { id?: string })?.id
    return json({ ...(typeof res === 'object' && res ? res : { id }), subagentId: id, parentId, relation: 'subagent' })
  })

  reg('list_agents', {
    title: 'List agents',
    description: 'Agent/subagent tree (roots and children). Orchestrator is typically the root; each agent_invoke child appears under you as a subagent.',
    inputSchema: {},
  }, () => json(deps.agentTree.tree()))

  reg('await_agent', {
    title: 'Await agent',
    description: 'Wait until a subagent/terminal exits; returns exit code and recent output. For squad missions prefer waiting on handoff_submit wake + handoff_list (structured result); use await_agent when you need to block until the pane process exits.',
    inputSchema: { id: z.string(), timeoutMs: z.number().int().positive().optional() },
  }, async (a) => {
    const r = await deps.agentTree.awaitExit(a.id as string, (a.timeoutMs as number) ?? 120_000)
    if (r === 'timeout') return err('timeout waiting for agent')
    if (r === 'gone') return err('agent not found')
    let output = ''
    try { output = String(await deps.bridge.request('terminals.read', { id: a.id })) } catch { /* best-effort */ }
    return json({ exitCode: r.exitCode, output, subagentId: a.id })
  })

  const proj = () => deps.currentProject()
  const noProj = () => err('nenhum projeto aberto')
  const changed = <T>(v: T): T => { deps.onPinsChanged(); return v }

  reg('list_pins', { title: 'List pins', description: 'List project pins (checklist)', inputSchema: {} },
    () => { const r = proj(); return r ? json(deps.pins.listPins(r)) : noProj() })
  reg('create_pin', { title: 'Create pin', description: 'Add a checklist pin to the project', inputSchema: { text: z.string() } },
    (a) => { const r = proj(); if (!r) return noProj(); const p = deps.pins.createPin(r, a.text as string); deps.onPinsChanged(); return json(p) })
  reg('update_pin', { title: 'Update pin', description: 'Edit a pin text', inputSchema: { id: z.string(), text: z.string() } },
    (a) => { const r = proj(); if (!r) return noProj(); deps.pins.updatePin(r, a.id as string, a.text as string); return changed(ok('updated')) })
  reg('set_pin_done', { title: 'Set pin done', description: 'Mark a pin done/undone', inputSchema: { id: z.string(), done: z.boolean() } },
    (a) => { const r = proj(); if (!r) return noProj(); deps.pins.setPinDone(r, a.id as string, a.done as boolean); return changed(ok('ok')) })
  reg('delete_pin', { title: 'Delete pin', description: 'Remove a pin', inputSchema: { id: z.string() } },
    (a) => { const r = proj(); if (!r) return noProj(); deps.pins.deletePin(r, a.id as string); return changed(ok('deleted')) })
  reg('get_notes', { title: 'Get notes', description: 'Get the project scratchpad notes', inputSchema: {} },
    () => { const r = proj(); return r ? ok(deps.pins.getNotes(r)) : noProj() })
  reg('set_notes', { title: 'Set notes', description: 'Replace the project scratchpad notes', inputSchema: { notes: z.string() } },
    (a) => { const r = proj(); if (!r) return noProj(); deps.pins.setNotes(r, a.notes as string); return changed(ok('saved')) })
  reg('append_notes', { title: 'Append notes', description: 'Append a line to the project notes', inputSchema: { chunk: z.string() } },
    (a) => { const r = proj(); if (!r) return noProj(); deps.pins.appendNotes(r, a.chunk as string); return changed(ok('appended')) })

  // --- F6 §4.4 memória compartilhada (OverMemory-like) — sem trust gate, exige projeto aberto ---

  reg('memory_write', {
    title: 'Memory write',
    description: 'Record a durable fact in the shared project memory (all agents of this project can read it later, across sessions)',
    inputSchema: {
      text: z.string().min(1).max(2000),
      tags: z.array(z.string().min(1).max(32)).max(8).optional(),
      author: z.string().max(64).optional(), // recomende MAESTRO_TERMINAL_ID ou nome do perfil; default 'agent'
    },
  }, (a) => {
    const r = proj(); if (!r) return noProj()
    const f = deps.memory.write(r, { text: a.text as string, tags: a.tags as string[] | undefined, author: (a.author as string) ?? 'agent' })
    deps.onMemoryChanged()
    return json(f)
  })

  reg('memory_read', {
    title: 'Memory read',
    description: 'Read durable facts from the shared project memory; filter by free-text query and/or tags. Returns at most `limit` facts (default 20, max 50) — pass a higher limit or filters to see more.',
    inputSchema: {
      query: z.string().optional(),
      tags: z.array(z.string()).optional(),
      limit: z.number().int().positive().max(50).optional(),
    },
  }, (a) => {
    const r = proj(); return r
      ? json(deps.memory.search(r, { query: a.query as string | undefined, tags: a.tags as string[] | undefined, limit: a.limit as number | undefined }))
      : noProj()
  })

  // Missões / tasks board (F2 §4.7) — tasks sem trust gate; mission_create com worktree gated.
  const missionsChanged = <T>(v: T): T => { deps.onMissionsChanged(); return v }

  reg('mission_create', {
    title: 'Create mission',
    description: 'Create a mission in the current project. Set useWorktree=true to isolate in a git worktree (requires trusted workspace).',
    inputSchema: {
      name: z.string(),
      mode: z.enum(['free', 'squad']).optional(),
      intake: z.string().optional(),
      useWorktree: z.boolean().optional(),
    },
  }, async (a) => {
    const r = proj()
    if (!r) return noProj()
    const useWorktree = Boolean(a.useWorktree)
    if (useWorktree && !trusted()) return trustErr()
    const id = randomUUID()
    let worktreePath: string | undefined
    if (useWorktree) {
      const wt = await deps.worktrees.add(r, { id, name: a.name as string })
      if (!wt.ok) return err(wt.message)
      worktreePath = wt.path
    }
    try {
      const mission = deps.missions.create(r, {
        id,
        name: a.name as string,
        mode: (a.mode as 'free' | 'squad' | undefined) ?? 'free',
        intake: (a.intake as string | undefined) ?? '',
        worktreePath,
      })
      deps.onMissionsChanged()
      deps.history.logActivity({
        category: 'mission', level: 'info', missionId: mission.id,
        message: `missão "${mission.name}" criada por agente${worktreePath ? ' (worktree)' : ''}`,
      })
      return json({ id: mission.id, worktreePath: mission.worktreePath })
    } catch (e) {
      return err(e instanceof Error ? e.message : String(e))
    }
  })

  reg('mission_set_status', {
    title: 'Set mission status',
    description: 'Set mission status to running, gate, or done. Use status:gate with reason to pause for human approval (a banner appears in Maestro; the human decision wakes you). Archiving is UI-only (destroys worktree/panes).',
    inputSchema: {
      missionId: z.string(),
      status: z.enum(['running', 'gate', 'done']),
      reason: z.string().optional(),
    },
  }, (a) => {
    const r = proj()
    if (!r) return noProj()
    const status = a.status as string
    if (status === 'archived') {
      return err('archived não permitido via MCP — use a UI do Maestro para arquivar (cleanup de worktree/panes)')
    }
    if (status !== 'running' && status !== 'gate' && status !== 'done') {
      return err('status inválido — use running, gate ou done; archived só via UI')
    }
    const reason = a.reason as string | undefined
    const m = deps.missions.setStatus(r, a.missionId as string, status, reason)
    if (!m) return err('missão não encontrada')
    // gate: avisa o humano; o maestro fica aguardando (nenhum wake até a decisão via mission:gate)
    if (status === 'gate') deps.notify('Maestro — gate de aprovação', reason || m.name)
    deps.history.logActivity({
      category: 'mission', level: status === 'gate' ? 'warn' : 'info', missionId: m.id,
      message: `missão "${m.name}" → ${status}${reason ? `: ${reason}` : ''}`,
    })
    return missionsChanged(json(m))
  })

  reg('task_create', {
    title: 'Create task',
    description: 'Create a todo task on a mission board. Prefer missionId from env MAESTRO_MISSION_ID. Set autor to your MAESTRO_TERMINAL_ID or agent name. Optional paneId: attach this task to the pane executing it (MAESTRO_TERMINAL_ID) so the Maestro status cockpit shows a faithful per-pane progress ("3/15") instead of a coarse lifecycle guess.',
    inputSchema: {
      missionId: z.string(),
      titulo: z.string(),
      autor: z.string().optional(),
      paneId: z.string().optional(),
    },
  }, (a) => {
    const r = proj()
    if (!r) return noProj()
    const missionId = a.missionId as string
    const mission = deps.missions.get(r, missionId)
    if (!mission) return err('missão não encontrada')
    if (mission.status === 'archived') return err('missão arquivada')
    const task = deps.missions.createTask(r, {
      missionId,
      titulo: a.titulo as string,
      autor: (a.autor as string | undefined) ?? 'agente',
      paneId: a.paneId as string | undefined,
    })
    if (!task) return err('missão não encontrada')
    return missionsChanged(json(task))
  })

  reg('task_update', {
    title: 'Update task',
    description: 'Update task state (todo/doing/done), title and/or the paneId it is attached to (see task_create)',
    inputSchema: {
      id: z.string(),
      estado: z.enum(['todo', 'doing', 'done']).optional(),
      titulo: z.string().optional(),
      paneId: z.string().optional(),
    },
  }, (a) => {
    const r = proj()
    if (!r) return noProj()
    const task = deps.missions.updateTask(r, a.id as string, {
      titulo: a.titulo as string | undefined,
      estado: a.estado as 'todo' | 'doing' | 'done' | undefined,
      paneId: a.paneId as string | undefined,
    })
    if (!task) return err('task não encontrada')
    return missionsChanged(json(task))
  })

  reg('task_list', {
    title: 'List tasks',
    description: 'List tasks for the current project, optionally filtered by missionId (prefer env MAESTRO_MISSION_ID)',
    inputSchema: {
      missionId: z.string().optional(),
    },
  }, (a) => {
    const r = proj()
    if (!r) return noProj()
    return json(deps.missions.listTasks(r, a.missionId as string | undefined))
  })

  // --- F4 §4.9 squad mode / handoffs ---

  // agent_invoke é registrada SÓ para sessões com identidade de pane cujo role é
  // orchestrator — workers e sessões sem pane nem a veem no tools/list (critério 1).
  const isOrchestrator = caller.terminalId != null && deps.paneRole(caller.terminalId) === 'orchestrator'
  if (isOrchestrator) {
    // Registro FORA da matriz (allow): uma sessão sem pane teria allow=null e receberia
    // agent_invoke indevidamente. Gating por identidade+role garante que só o orquestrador a vê.
    const agentInvoke: Handler = async (a) => {
      // defesa em profundidade: re-checa role no call (sessão criada antes da atribuição de role)
      if (caller.terminalId == null || deps.paneRole(caller.terminalId) !== 'orchestrator') {
        return err('agent_invoke é exclusiva do pane orquestrador')
      }
      if (!trusted()) return trustErr()
      const missionId = deps.missionOf(caller.terminalId)
      const resolved = deps.resolveAgent(a.agent as string, missionId)
      if (!resolved) return err(`agente "${String(a.agent)}" não está no roster/catálogo — verifique list_profiles`)
      try {
        // F9 (Config Geral): sem model explícito na invocação NEM no próprio profile do
        // worker, cai no settings.orchestratorModel (deps.defaultModel) — o override da
        // invocação (a.model) e o default do agente (entry.model) continuam vencendo.
        const profileEntry = deps.effectiveEntries()[resolved.profileId]
        const entryModel = profileEntry?.model
        const entryEffort = profileEntry?.effort
        let model = (a.model as string | undefined) ?? entryModel
        let effort = (a.effort as EffortLevel | undefined) ?? entryEffort
        let briefingArg = a.briefing as string
        // CLI forçado pela tabela de harness (tela "Harness por tipo de task"). undefined =
        // o pane roda no CLI do próprio profile, como sempre.
        let forcedCli: CliId | undefined

        // F8 (Harness automático) §3.4 ponto 1 — só entra em jogo com o toggle ligado
        // (settings.autoHarness.enabled); ausente/false = comportamento idêntico ao de hoje.
        // Precedência preservada: invocação explícita (a.model/a.effort) > profile/roster
        // (entryModel/entryEffort) > tabela (este bloco) > deps.defaultModel (abaixo).
        const auto = deps.autoHarness?.()
        if (auto?.enabled) {
          const classification = classificationFor(a, briefingArg)
          const table = effectiveHarness(auto.override)
          if (classification.type) {
            const harnessEntry = table[classification.type]
            forcedCli = harnessEntry.cli
            if (model === undefined) {
              // model explícito do tipo vence o tier; sem ele, o tier vira modelo concreto
              // na coluna do CLI que vai de fato rodar (forçado > o do profile).
              model =
                harnessEntry.model ??
                tierModel(forcedCli ?? cliKind(profileEntry?.command ?? ''), harnessEntry.tier, auto.modelTiers)
            }
            if (effort === undefined) {
              effort = effortFor(classification.complexity, classification.tags, harnessEntry.effortFloor, harnessEntry.effortCeil)
            }
          }
          // briefing "pelado" (sem estrutura de blocos) → enriquece com o template do §6,
          // mesmo quando o tipo não foi classificado (buildBriefing degrada com type: null).
          if (looksUnstructured(briefingArg)) {
            briefingArg = buildBriefing({
              intake: briefingArg,
              type: classification.type,
              complexity: classification.complexity,
              tags: classification.tags,
            }, table)
          }
        }
        model = model ?? deps.defaultModel?.()

        // Subagente: parentId = orquestrador (árvore pai→filho). Handoff e close usam isso.
        const res = await deps.bridge.request('terminals.spawn', {
          profileId: resolved.profileId,
          name: resolved.agentName,
          parentId: caller.terminalId,
          model,
          effort,
          cli: forcedCli,
        })
        const workerId = (res as { id?: string })?.id
        if (!workerId) return err('spawn não retornou id do pane')
        deps.squad.registerInvocation({
          workerId,
          orchestratorId: caller.terminalId,
          missionId,
          agentName: resolved.agentName,
          invokedAt: Date.now(),
        })
        // F6 §4.3 + F4 §4.8: anexa memórias relevantes do projeto ao fim do briefing (já
        // enriquecido pelo bloco F8 acima quando o autoHarness estava ligado e o briefing
        // veio pelado). Sem projeto aberto ou sem fato relevante, segue intacto.
        const root = proj()
        if (root) {
          const block = renderMemoryBlock(relevantFacts(deps.memory.list(root), briefingArg, 8))
          if (block) briefingArg = `${briefingArg}\n\n${block}`
        }
        // role worker: prompt curto + arquivo; quiet longo + nudge se preso no welcome/paste
        deps.briefing.inject(workerId, briefingArg, { cwd: root, role: 'worker' })
        deps.history.logActivity({
          category: 'agent', level: 'info', missionId, paneId: workerId,
          message: `subagente "${resolved.agentName}" invocado (pane ${workerId}, parent ${caller.terminalId})`,
        })
        // terminalId mantido p/ retrocompat; subagentId/parentId/relation explicitam o modelo.
        // Orquestrador NÃO deve "brewing" esperando: o wake chega no handoff (ou stall).
        return json({
          terminalId: workerId,
          subagentId: workerId,
          parentId: caller.terminalId,
          agent: resolved.agentName,
          relation: 'subagent',
          wait: 'handoff_or_stall_wake',
          hint: 'Não fique em loop cogitando. Pare o turno; o Maestro acorda você no handoff (ou se o worker travar/sair sem entrega).',
        })
      } catch (e) {
        return err(e instanceof Error ? e.message : String(e))
      }
    }
    handlers['agent_invoke'] = agentInvoke
    mcp.registerTool('agent_invoke', {
      title: 'Invoke subagent',
      description: 'Spawn a roster/catalog agent as YOUR SUBAGENT (child pane: parentId = you). Orchestrator only. The subagent receives the briefing, works alone, and MUST return via handoff_submit — that wakes you and restores control. Pane auto-closes ~30s after an accepted handoff. Prefer this over spawn_sub_agent/spawn_terminal for mission work. Route by complexity: cheaper model for simple work; strong default for hard tasks; effort dials reasoning. With automatic harness enabled, omit model/effort and pass taskType (fix/feature/refactor/investigate/review/test/docs/design/ops) and/or complexity (trivial/simples/media/complexa/fronteira). Plain-text briefings without ## headers get auto-structured. Returns { subagentId, parentId, agent, relation:"subagent" }.',
      inputSchema: {
        agent: z.string(),
        briefing: z.string().min(1),
        model: z.string().optional(),
        effort: effortSchema.optional(),
        taskType: taskTypeSchema.optional(),
        complexity: complexitySchema.optional(),
      },
    }, agentInvoke as never)
  }

  reg('handoff_submit', {
    title: 'Submit handoff',
    description: 'Subagent → parent: deliver a structured result to your orchestrator (parent in the agent tree). Invalid payloads are rejected with fix instructions. On acceptance control returns to the parent and your pane auto-closes ~30s later (pass keepPane:true to stay open).',
    inputSchema: {
      // frouxo de propósito — validação estrita roda no handler (F4 §4.5) para a recusa
      // sair como refação amigável em PT-BR em vez do erro de protocolo do SDK.
      status: z.string(),
      summary: z.string(),
      artifacts: z.array(z.object({ path: z.string().optional(), description: z.string() })).optional(),
      details: z.string().optional(),
      nextSteps: z.array(z.string()).optional(),
      keepPane: z.boolean().optional(),
    },
  }, (a) => {
    if (caller.terminalId == null) return err('handoff exige sessão de pane (token por-pane)')
    const parsed = handoffPayloadSchema.safeParse(a)
    if (!parsed.success) {
      const issues = parsed.error.issues
        .map((i) => `- ${i.path.join('.') || '(raiz)'}: ${i.message}`)
        .join('\n')
      return err(`entrega recusada — refaça:\n${issues}`)
    }
    const payload = parsed.data
    const inv = deps.squad.invocationOf(caller.terminalId)
    const node = deps.agentTree.get(caller.terminalId)
    const to = inv?.orchestratorId ?? node?.parentId ?? null
    if (!to) return err('nenhum orquestrador associado a este pane')
    const agentName = inv?.agentName ?? node?.name ?? caller.terminalId
    const missionId = inv?.missionId ?? deps.missionOf(caller.terminalId)
    const handoff = deps.handoffs.add({
      missionId: missionId ?? null,
      projectRoot: deps.currentProject(),
      from: { terminalId: caller.terminalId, agentName },
      to,
      status: payload.status,
      summary: payload.summary,
      artifacts: payload.artifacts,
      details: payload.details,
      nextSteps: payload.nextSteps,
    })
    // cancela watchdog idle/timeout — entrega válida
    deps.squad.markHandoffDone(caller.terminalId)
    // fallback durável para read_inbox (await_agent/mailbox seguem funcionando)
    deps.mailbox.send({ from: caller.terminalId, to, text: `handoff ${handoff.id}: ${payload.summary}` })
    const truncated = payload.summary.length > 280 ? `${payload.summary.slice(0, 280)}…` : payload.summary
    // Wake deferred (espera silêncio no PTY do orquestrador). Mensagem acionável: id do
    // handoff + ordem explícita para NÃO só "anotar" — retomar o loop agora.
    const woke = deps.wake.wake(
      to,
      `[maestro] HANDOFF ${handoff.id} de "${agentName}" (${payload.status}). ${truncated} ` +
        `Aja AGORA: 1) handoff_list 2) task_update na task em doing 3) próximo agent_invoke OU mission_set_status gate/done. Não espere o humano.`,
    )
    if (!woke) {
      // orquestrador sumiu do AgentTree — ainda persiste handoff/mailbox; log p/ debug
      deps.history.logActivity({
        category: 'handoff', level: 'warn', missionId, paneId: caller.terminalId,
        message: `handoff ${handoff.id} aceito mas wake falhou (orquestrador ${to} não running)`,
      })
    }
    if (!payload.keepPane) deps.squad.scheduleClose(caller.terminalId)
    deps.onHandoffsChanged()
    deps.history.logActivity({
      category: 'handoff', level: payload.status === 'blocked' ? 'warn' : 'info', missionId, paneId: caller.terminalId,
      message: `entrega de "${agentName}" (${payload.status}): ${truncated}`,
    })
    return json({ id: handoff.id, accepted: true, paneClosesInMs: payload.keepPane ? null : deps.squad.closeDelayMs })
  })

  reg('handoff_list', {
    title: 'List handoffs',
    description: 'List recent handoffs (mission-scoped when missionId given)',
    inputSchema: { missionId: z.string().optional(), limit: z.number().int().positive().max(50).optional() },
  }, (a) => json(deps.handoffs.list({
    missionId: a.missionId as string | undefined,
    projectRoot: deps.currentProject() ?? undefined,
    limit: a.limit as number | undefined,
  })))

  // --- F5 §4.11 skills / catálogo (marketplace OSS) ---

  reg('catalog_search', {
    title: 'Search catalog',
    description: 'Busca skills/agentes/hooks no maestro-registry (marketplace OSS)',
    inputSchema: { query: z.string(), cli: skillCliSchema.optional() },
  }, async (a) => json(await deps.catalog.search(a.query as string, a.cli as SkillCli | undefined)))

  reg('catalog_install', {
    title: 'Install item from catalog',
    description: 'Instala uma skill/agente/hook do maestro-registry no CLI alvo',
    inputSchema: { id: z.string(), cli: skillCliSchema.optional() },
  }, async (a) => {
    if (!trusted()) return trustErr() // mesmo gate de spawn_terminal (tools.ts:36-37)
    const r = await deps.catalog.install(a.id as string, (a.cli as SkillCli) ?? 'claude')
    return json(r)
  })

  // --- F8 §4.9 receitas + cron ---

  reg('recipe_list', {
    title: 'List recipes',
    description: 'List available mission recipes (builtins + saved presets) — shape, roster size, mode',
    inputSchema: {},
  }, () => json(deps.recipes.list().map((r) => ({
    id: r.id, name: r.name, mode: r.mode, description: r.description, builtin: r.builtin === true, rosterSize: r.roster.length,
  }))))

  reg('recipe_get', { title: 'Get recipe', description: 'Get a recipe by id (full shape: roster, intake, gates)', inputSchema: { id: z.string() } },
    (a) => { const r = deps.recipes.get(a.id as string); return r ? json(r) : err('receita não encontrada') })

  reg('recipe_save', {
    title: 'Save recipe',
    description: 'Save (create or upsert-by-id) a mission recipe preset. Builtin ids are read-only.',
    inputSchema: { recipe: recipeInputSchema },
  }, (a) => {
    try {
      const saved = deps.recipes.save(a.recipe as RecipeInput)
      deps.onRecipesChanged()
      return json({ id: saved.id })
    } catch (e) {
      return err(e instanceof Error ? e.message : String(e))
    }
  })

  reg('cron_create', {
    title: 'Create cron job',
    description: 'Schedule a recurring mission (from a recipeId, or a raw missionInput) with a 5-field cron expression. Requires an open, trusted project.',
    inputSchema: {
      name: z.string(),
      schedule: z.string(),
      recipeId: z.string().optional(),
      missionInput: missionStartSchema.optional(),
      intakeOverrides: z.record(z.string(), z.string()).optional(),
    },
  }, (a) => {
    // job sem projectRoot não teria onde rodar nem o que validar no disparo — checa
    // projeto aberto ANTES do trust gate (trusted() com root null devolveria true).
    const root = proj()
    if (!root) return noProj()
    if (!trusted()) return trustErr()
    const hasRecipe = typeof a.recipeId === 'string' && a.recipeId.length > 0
    const hasMission = a.missionInput != null
    if (hasRecipe === hasMission) return err('informe recipeId OU missionInput (exatamente um)')
    const action: CronAction = hasRecipe
      ? { kind: 'recipe', recipeId: a.recipeId as string, intakeOverrides: a.intakeOverrides as Record<string, string> | undefined }
      : { kind: 'mission', missionInput: a.missionInput as MissionStartInput }
    try {
      const job = deps.cron.create({ name: a.name as string, schedule: a.schedule as string, action })
      deps.onCronChanged()
      return json(job)
    } catch (e) {
      return err(e instanceof Error ? e.message : String(e))
    }
  })

  reg('cron_list', { title: 'List cron jobs', description: 'List scheduled cron jobs (with lastRun)', inputSchema: {} },
    () => json(deps.cron.list()))

  reg('cron_delete', { title: 'Delete cron job', description: 'Cancel and remove a scheduled cron job', inputSchema: { id: z.string() } },
    (a) => {
      const removed = deps.cron.delete(a.id as string)
      if (!removed) return err('agendamento não encontrado')
      deps.onCronChanged()
      return ok('deleted')
    })

  // --- Mídia — geração de imagem/vídeo/voz (key só no main; nunca em texto plano/renderer) ---

  const mediaOutDir = (root: string) => join(root, 'assets', 'generated')

  // resolve o provider (explícito ou default habilitado+com-key da modalidade) e valida a
  // pré-condição (molde de pins/memory: sem projeto → noProj; sem key → PT-BR explícito).
  function resolveMediaProvider(modality: MediaModality, requested: string | undefined): { ok: true; id: MediaProviderId } | { ok: false; result: ToolResult } {
    if (requested != null) {
      const id = requested as MediaProviderId
      if (deps.media.list().find((p) => p.id === id)?.modality !== modality) {
        return { ok: false, result: err(`provider "${requested}" inválido para geração de ${modality}`) }
      }
      if (!deps.media.isReady(id)) return { ok: false, result: err(`sem key configurada para ${id}`) }
      return { ok: true, id }
    }
    const id = deps.media.defaultFor(modality)
    if (!id) return { ok: false, result: err(`nenhum provider de ${modality} habilitado — configure em Mídia`) }
    return { ok: true, id }
  }

  reg('image_generate', {
    title: 'Generate image',
    description: 'Generate an image from a text prompt via a configured media provider (Gemini or OpenAI). Saves the file under <project>/assets/generated and returns its path.',
    inputSchema: {
      prompt: z.string().min(1),
      provider: z.enum(['imageGoogle', 'imageOpenai']).optional(),
      aspect: z.string().optional(),
    },
  }, async (a) => {
    const root = proj(); if (!root) return noProj()
    const resolved = resolveMediaProvider('image', a.provider as string | undefined)
    if (!resolved.ok) return resolved.result
    const apiKey = deps.media.reveal(resolved.id)
    if (!apiKey) return err(`sem key configurada para ${resolved.id}`)
    try {
      const r = await generateImage({
        provider: resolved.id as 'imageGoogle' | 'imageOpenai',
        prompt: a.prompt as string,
        aspect: a.aspect as string | undefined,
        apiKey,
        outDir: mediaOutDir(root),
      })
      return json(r)
    } catch (e) {
      return err(e instanceof Error ? e.message : String(e))
    }
  })

  reg('video_generate', {
    title: 'Generate video',
    description: 'Generate a short video clip from a text prompt via Replicate. Saves the file under <project>/assets/generated and returns its path.',
    inputSchema: {
      prompt: z.string().min(1),
      provider: z.enum(['videoReplicate']).optional(),
      // Allowlist explícita de modelos oficiais Replicate — nenhum agente invoca modelo
      // arbitrário/caro por fora dela. seedance-1-lite (default) fica em providers.ts.
      model: z.enum(['seedance-1-lite', 'kling-v2.1', 'wan-2.2-t2v-fast']).optional(),
    },
  }, async (a) => {
    const root = proj(); if (!root) return noProj()
    const resolved = resolveMediaProvider('video', a.provider as string | undefined)
    if (!resolved.ok) return resolved.result
    const apiKey = deps.media.reveal(resolved.id)
    if (!apiKey) return err(`sem key configurada para ${resolved.id}`)
    try {
      const r = await generateVideo({
        provider: 'videoReplicate',
        prompt: a.prompt as string,
        apiKey,
        outDir: mediaOutDir(root),
        model: a.model as 'seedance-1-lite' | 'kling-v2.1' | 'wan-2.2-t2v-fast' | undefined,
      })
      return json(r)
    } catch (e) {
      return err(e instanceof Error ? e.message : String(e))
    }
  })

  reg('audio_generate', {
    title: 'Generate audio',
    description: 'Generate speech audio from text via ElevenLabs. Saves the file under <project>/assets/generated and returns its path.',
    inputSchema: {
      text: z.string().min(1),
      provider: z.enum(['audioElevenlabs']).optional(),
      // voice_id é interpolado no path da URL do ElevenLabs (providers.ts) — regex obrigatória
      // aqui, senão input de agente sem validação vira injeção de path.
      voice_id: z.string().regex(/^[A-Za-z0-9]{10,40}$/).optional(),
    },
  }, async (a) => {
    const root = proj(); if (!root) return noProj()
    const resolved = resolveMediaProvider('audio', a.provider as string | undefined)
    if (!resolved.ok) return resolved.result
    const apiKey = deps.media.reveal(resolved.id)
    if (!apiKey) return err(`sem key configurada para ${resolved.id}`)
    try {
      const r = await generateAudio({
        provider: 'audioElevenlabs',
        text: a.text as string,
        apiKey,
        outDir: mediaOutDir(root),
        voiceId: a.voice_id as string | undefined,
      })
      return json(r)
    } catch (e) {
      return err(e instanceof Error ? e.message : String(e))
    }
  })

  reg('media_providers', {
    title: 'List media providers',
    description: 'List media generation providers (image/video/audio) and whether each is enabled and has a key configured (never the key itself)',
    inputSchema: {},
  }, () => json(deps.media.list().map((p) => ({ id: p.id, modality: p.modality, tool: p.tool, enabled: p.enabled, hasKey: p.hasKey }))))

  return handlers
}
