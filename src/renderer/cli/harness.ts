// Flags de role + model/effort por CLI (F3 §4.4). Puro, mesmo contrato do yoloInject:
// switch por basename sem extensão; CLI desconhecido → no-op silencioso.
// Role restritivo (orchestrator/scout/reviewer) injeta flags; executor nunca.

import type { EffortLevel } from '@shared/types'
import type { ResolvedHarness } from '@shared/agents'

const kind = (cmd: string): string =>
  (cmd.split(/[\\/]/).pop() ?? cmd).replace(/\.(exe|cmd|bat|ps1)$/i, '').toLowerCase()

/** Roles que restringem o pane localmente (executor não — trabalha sem flags de role). */
const RESTRICTIVE: ReadonlySet<string> = new Set(['orchestrator', 'scout', 'reviewer'])

const THINKING_TOKENS: Record<EffortLevel, string> = {
  minimal: '1024',
  low: '4096',
  medium: '8192',
  high: '16384',
  xhigh: '31999',
}

export interface HarnessInject {
  args: string[]
  env: Record<string, string>
  /** true quando yolo conflitaria com a restrição de role (codex --sandbox read-only). */
  suppressYolo?: boolean
}

export function harnessInject(command: string, h: ResolvedHarness): HarnessInject {
  const args: string[] = []
  const env: Record<string, string> = {}
  let suppressYolo = false
  const k = kind(command)
  const restrictive = h.role !== undefined && RESTRICTIVE.has(h.role)

  switch (k) {
    case 'claude': {
      if (h.model) args.push('--model', h.model)
      if (h.effort) env.MAX_THINKING_TOKENS = THINKING_TOKENS[h.effort]
      if (restrictive) {
        // orchestrator/scout: sem Bash/Edit/Write; reviewer: Bash liberado p/ testes
        const tools =
          h.role === 'reviewer'
            ? 'Edit,Write,NotebookEdit'
            : 'Bash,Edit,Write,NotebookEdit'
        args.push('--disallowedTools', tools)
      }
      // Pane com role participa de squad: as tools da Queen precisam fluir sem prompt
      // (agent_invoke/handoff_* a cada passo). Allowlist só do servidor MCP "maestro" —
      // não é bypass: Bash/Edit continuam regidos pelo role/permissões normais.
      if (h.role !== undefined) args.push('--allowedTools', 'mcp__maestro')
      break
    }
    case 'codex': {
      if (h.model) args.push('-m', h.model)
      if (h.effort) args.push('-c', `model_reasoning_effort="${h.effort}"`)
      if (restrictive) {
        args.push('--sandbox', 'read-only')
        // --dangerously-bypass-approvals-and-sandbox conflita com --sandbox read-only
        suppressYolo = true
      }
      break
    }
    case 'gemini': {
      if (h.model) args.push('-m', h.model)
      // effort e role: no-op (sem flag equivalente — só camada Queen)
      break
    }
    case 'opencode': {
      if (h.model) args.push('--model', h.model)
      if (restrictive) {
        env.OPENCODE_PERMISSION =
          h.role === 'reviewer'
            ? '{"edit":"deny"}'
            : '{"edit":"deny","bash":"deny"}'
      }
      break
    }
    case 'amp':
    case 'antigravity':
    case 'agy':
      // documentado: só camada Queen
      break
    default:
      // CLI desconhecido → no-op silencioso
      break
  }

  return suppressYolo ? { args, env, suppressYolo: true } : { args, env }
}
