import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import type { Mailbox } from './mailbox'
import type { RendererBridge } from './rendererBridge'
import type { Discussion } from '@shared/discussion/types'
import type { AgentRole, ProfileEntry } from '@shared/types'
import type { AgentTree } from './agentTree'
import type { PinsStore } from '../pins/pinsStore'
import type { MissionStore } from '../missions/missionStore'
import type { WorktreeService } from '../git/worktreeService'
import { toolsForRole } from '@shared/agents'
import { effortSchema } from '@shared/schemas'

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
  missions: MissionStore
  worktrees: Pick<WorktreeService, 'add' | 'remove' | 'list' | 'prune'>
  onMissionsChanged: () => void
  /** Nó vivo sem role → undefined (sem filtro). Não distingue nó ausente — use hasTerminal. */
  roleOf: (terminalId: string) => AgentRole | undefined
  /** true se o terminal existe no AgentTree (distingue nó ausente do tri-estado). */
  hasTerminal: (terminalId: string) => boolean
}

type ToolResult = { content: { type: 'text'; text: string }[]; isError?: boolean }
type Handler = (args: Record<string, unknown>) => Promise<ToolResult> | ToolResult
const ok = (text: string): ToolResult => ({ content: [{ type: 'text', text }] })
const err = (text: string): ToolResult => ({ content: [{ type: 'text', text }], isError: true })
const json = (v: unknown): ToolResult => ok(JSON.stringify(v))

/**
 * Registra as tools MCP da Queen.
 * @param terminalId tid da sessão (?tid= na URL). Ausente = sem filtro (retrocompat).
 *
 * Tri-estado do role:
 * - sem tid → sem filtro
 * - tid de nó vivo sem role → sem filtro (retrocompat, critério 4)
 * - tid de nó AUSENTE → scout (mais restritivo)
 * Não usar `roleOf(tid) ?? 'scout'`: colapsa vivo-sem-role com ausente.
 */
export function registerQueenTools(mcp: McpServer, deps: QueenToolDeps, terminalId?: string): Record<string, Handler> {
  const handlers: Record<string, Handler> = {}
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
    description: 'Spawn a child terminal under a parent agent (use your own MAESTRO_TERMINAL_ID as parentId). Optional model/effort override the agent defaults for this invocation only.',
    inputSchema: {
      parentId: z.string(),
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
      parentId: a.parentId,
      model: a.model,
      effort: a.effort,
    }))
  })

  reg('list_agents', { title: 'List agents', description: 'Get the agent/terminal hierarchy (tree)', inputSchema: {} },
    () => json(deps.agentTree.tree()))

  reg('await_agent', { title: 'Await agent', description: 'Wait until an agent (terminal) exits; returns exit code and recent output', inputSchema: { id: z.string(), timeoutMs: z.number().int().positive().optional() } },
    async (a) => {
      const r = await deps.agentTree.awaitExit(a.id as string, (a.timeoutMs as number) ?? 120_000)
      if (r === 'timeout') return err('timeout waiting for agent')
      if (r === 'gone') return err('agent not found')
      let output = ''
      try { output = String(await deps.bridge.request('terminals.read', { id: a.id })) } catch { /* best-effort */ }
      return json({ exitCode: r.exitCode, output })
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
      return json({ id: mission.id, worktreePath: mission.worktreePath })
    } catch (e) {
      return err(e instanceof Error ? e.message : String(e))
    }
  })

  reg('mission_set_status', {
    title: 'Set mission status',
    description: 'Set mission status to running, gate, or done. Archiving is UI-only (destroys worktree/panes).',
    inputSchema: {
      missionId: z.string(),
      status: z.enum(['running', 'gate', 'done']),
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
    const m = deps.missions.setStatus(r, a.missionId as string, status)
    if (!m) return err('missão não encontrada')
    return missionsChanged(json(m))
  })

  reg('task_create', {
    title: 'Create task',
    description: 'Create a todo task on a mission board. Prefer missionId from env MAESTRO_MISSION_ID. Set autor to your MAESTRO_TERMINAL_ID or agent name.',
    inputSchema: {
      missionId: z.string(),
      titulo: z.string(),
      autor: z.string().optional(),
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
    })
    if (!task) return err('missão não encontrada')
    return missionsChanged(json(task))
  })

  reg('task_update', {
    title: 'Update task',
    description: 'Update task state (todo/doing/done) and/or title',
    inputSchema: {
      id: z.string(),
      estado: z.enum(['todo', 'doing', 'done']).optional(),
      titulo: z.string().optional(),
    },
  }, (a) => {
    const r = proj()
    if (!r) return noProj()
    const task = deps.missions.updateTask(r, a.id as string, {
      titulo: a.titulo as string | undefined,
      estado: a.estado as 'todo' | 'doing' | 'done' | undefined,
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

  return handlers
}
