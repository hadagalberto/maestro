import { useGrid } from '../store/gridStore'
import { useProject } from '../store/projectStore'
import { readTerminal } from './terminalRegistry'
import { queenEnv } from './queenInfo'
import { paneFromProfile } from '../missions/paneFromProfile'
import type { EffortLevel, PaneConfig } from '@shared/types'
import type { CliId } from '@shared/providers'
import type { QueenRequest } from '@shared/queen'

function uuid(): string { return crypto.randomUUID() }

async function handle(req: QueenRequest): Promise<unknown> {
  const grid = useGrid.getState()
  const proj = useProject.getState()
  switch (req.op) {
    case 'terminals.list':
      return grid.panes.map((p) => ({ id: p.id, name: p.name, command: p.command }))
    case 'terminals.spawn': {
      const a = req.args as {
        profileId?: string
        command?: string
        name?: string
        parentId?: string
        model?: string
        effort?: EffortLevel
        // CLI forçado pela tabela de harness por tipo de task (agent_invoke) — troca o
        // binário do pane mantendo o profile. Ausente = CLI do profile.
        cli?: CliId
        // arg interno main→renderer (MissionRunner) — NÃO exposto no inputSchema da tool
        // spawn_terminal (tools.ts); agentes MCP não ganham esse poder.
        mission?: { id: string; worktreePath?: string }
      }
      let pane: PaneConfig
      if (a.profileId) {
        const prof = proj.profiles.find((p) => p.id === a.profileId)
        if (!prof) throw new Error(`profile ${a.profileId} not found`)
        // model/effort da invocação MCP vencem o default do agente (role fica do perfil)
        const invocation =
          a.model !== undefined || a.effort !== undefined
            ? { model: a.model, effort: a.effort }
            : undefined
        pane = paneFromProfile(prof, {
          projectRoot: proj.currentProject,
          parentId: a.parentId,
          invocation,
          cli: a.cli,
          mission: a.mission ?? null,
        })
      } else if (a.command) {
        // command cru: sem role → toolset completo na Queen (retrocompat)
        const id = uuid()
        pane = {
          id,
          name: a.name ?? a.command,
          command: a.command,
          cwd: proj.currentProject ?? '.',
          env: { ...queenEnv(id), MAESTRO_TERMINAL_ID: id },
          origin: 'user',
          projectRoot: proj.currentProject ?? undefined,
          parentId: a.parentId,
        }
      } else throw new Error('profileId or command required')
      grid.addPane(pane)
      return { id: pane.id }
    }
    case 'terminals.kill': {
      const id = (req.args as { id: string }).id
      const ids = grid.removePaneTree(id)
      for (const i of ids) void window.term.invoke('pty:kill', { id: i })
      return { ok: true }
    }
    case 'terminals.read': {
      const a = req.args as { id: string; maxChars?: number }
      return readTerminal(a.id, a.maxChars)
    }
    case 'terminals.write': {
      const a = req.args as { id: string; data: string }
      await window.term.invoke('pty:write', { id: a.id, data: a.data })
      return { ok: true }
    }
    default: throw new Error(`unknown op ${req.op}`)
  }
}

export function mountQueenBridge(): () => void {
  return window.term.onQueenRequest((req) => {
    handle(req).then(
      (result) => window.term.queenRespond({ reqId: req.reqId, ok: true, result }),
      (e: unknown) => window.term.queenRespond({ reqId: req.reqId, ok: false, error: e instanceof Error ? e.message : String(e) }),
    )
  })
}

/** Exposto só para testes unitários do bridge (spawn com model/effort). */
export const __test = { handle }
