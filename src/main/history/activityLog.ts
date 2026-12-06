// HISTÓRICO §4.2 — log de atividade (timeline de eventos do ciclo de vida). Ver
// jsonlStore.ts para a decisão de formato/persistência. Emissão nos pontos que já existem:
// agent_invoke, handoff_submit, mission_create (tools.ts, MCP) e mission:create (ipcRouter.ts, UI),
// mission_set_status (tools.ts, MCP) e mission:setStatus/mission:gate (ipcRouter.ts, UI/humano),
// mission:archive, exit de pane (ver ipcRouter.ts, queen/tools.ts e index.ts).
import { randomUUID } from 'node:crypto'
import { JsonlStore } from './jsonlStore'
import type { ActivityRow, ActivityFilter, ActivityCategory, ActivityLevel } from '@shared/history'

// Cap fixo em 20k linhas: ~200 B/linha ⇒ arquivo ~4 MB e array em memória trivial;
// eventos de ciclo de vida são de baixa taxa (dezenas por sessão), então 20k cobre meses de
// uso mesmo em cenário multi-agente pesado. Não subir (não compra nada) nem descer (arrisca
// perder histórico sem ganho — a compactação do JsonlStore já amortiza I/O).
export const ACTIVITY_LOG_CAP = 20_000

export interface ActivityInput {
  category: ActivityCategory
  level: ActivityLevel
  missionId?: string | null
  paneId?: string
  message: string
  metadata?: Record<string, unknown>
}

export class ActivityLog {
  private jsonl: JsonlStore<ActivityRow>

  constructor(file: string, private now: () => number = () => Date.now(), cap = ACTIVITY_LOG_CAP) {
    this.jsonl = new JsonlStore<ActivityRow>(file, cap, (row) =>
      typeof row === 'object' && row !== null &&
      'ts' in row && typeof row.ts === 'number' && 'message' in row && typeof row.message === 'string')
  }

  append(input: ActivityInput): ActivityRow {
    const row: ActivityRow = { id: randomUUID(), ts: this.now(), ...input }
    this.jsonl.append(row)
    return row
  }

  /** MRU (mais recentes primeiro), limit default 200. */
  list(f: ActivityFilter = {}): ActivityRow[] {
    let arr = [...this.jsonl.all()]
    if (f.category != null) arr = arr.filter((r) => r.category === f.category)
    if (f.level != null) arr = arr.filter((r) => r.level === f.level)
    if (f.missionId != null) arr = arr.filter((r) => r.missionId === f.missionId)
    const limit = f.limit ?? 200
    return arr.slice().reverse().slice(0, limit)
  }
}
