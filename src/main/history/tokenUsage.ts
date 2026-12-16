// HISTÓRICO §4.1 — persistência de custo/tokens. Ver jsonlStore.ts para a decisão de
// formato/persistência.
//
// Anti-double-count: TelemetryService acumula totais CUMULATIVOS por pane (não deltas) — o
// mesmo pane, mesmo depois de um auto-restart do processo, continua somando no MESMO
// acumulador até ser removido do grid (ver TelemetryService.paneOpened/paneClosed). Por isso
// gravamos UMA linha por pane, só no momento da remoção real (pty:kill, ANTES de
// telemetry.paneRemoved apagar o estado — ver ipcRouter.ts) — nunca em paneClosed (exit de
// processo), que não é o fim de vida do pane (pode reabrir via auto-restart) e gravar ali
// duplicaria o total quando o pane for removido de fato depois.
// Complemento (desvio registrado): painéis que ficam abertos entre sessões do app (nunca
// removidos) perderiam o acumulado ao fechar o Maestro — mitigado gravando um checkpoint de
// todos os panes vivos em `before-quit` (index.ts). Sessões que somam checkpoint + linha final
// não dobram contagem porque o acumulador da NOVA sessão do app começa do zero (processo novo).
import { randomUUID } from 'node:crypto'
import { JsonlStore } from './jsonlStore'
import type { TokenUsageRow, TokenUsageFilter, TokenUsageSummary, TokenUsageByBucket } from '@shared/history'

export const TOKEN_USAGE_CAP = 50_000

export interface TokenUsageInput {
  model?: string
  sessionId?: string
  missionId?: string | null
  agentName?: string
  paneId: string
  inputTokens: number
  outputTokens: number
  cacheReadTokens: number
  cacheWriteTokens: number
  costUsd?: number | null
}

function emptyBucket(key: string): TokenUsageByBucket {
  return { key, inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, costUsd: 0, count: 0 }
}

function addToBucket(map: Map<string, TokenUsageByBucket>, key: string, r: TokenUsageRow): void {
  const cur = map.get(key) ?? emptyBucket(key)
  cur.inputTokens += r.inputTokens
  cur.outputTokens += r.outputTokens
  cur.cacheReadTokens += r.cacheReadTokens
  cur.cacheWriteTokens += r.cacheWriteTokens
  cur.costUsd += r.costUsd ?? 0
  cur.count += 1
  map.set(key, cur)
}

export class TokenUsageStore {
  private jsonl: JsonlStore<TokenUsageRow>

  constructor(file: string, private now: () => number = () => Date.now(), cap = TOKEN_USAGE_CAP) {
    this.jsonl = new JsonlStore<TokenUsageRow>(file, cap, (row) => {
      if (typeof row !== 'object' || row === null) return false
      const r = row as Partial<TokenUsageRow>
      return typeof r.createdAt === 'number' && Math.abs(r.createdAt) <= 8.64e15 &&
        [r.inputTokens, r.outputTokens, r.cacheReadTokens, r.cacheWriteTokens, r.costUsd ?? 0].every(Number.isFinite)
    })
  }

  append(input: TokenUsageInput): TokenUsageRow {
    const row: TokenUsageRow = { id: randomUUID(), createdAt: this.now(), ...input }
    this.jsonl.append(row)
    return row
  }

  private filtered(f: TokenUsageFilter): TokenUsageRow[] {
    let arr = [...this.jsonl.all()]
    if (f.missionId != null) arr = arr.filter((r) => r.missionId === f.missionId)
    if (f.agentName != null) arr = arr.filter((r) => r.agentName === f.agentName)
    if (f.model != null) arr = arr.filter((r) => r.model === f.model)
    if (f.sinceMs != null) arr = arr.filter((r) => r.createdAt >= f.sinceMs!)
    return arr
  }

  /** MRU (mais recentes primeiro), limit default 500. */
  list(f: TokenUsageFilter = {}): TokenUsageRow[] {
    const limit = f.limit ?? 500
    return this.filtered(f).slice().reverse().slice(0, limit)
  }

  /** Agrega o conjunto filtrado INTEIRO (ignora `limit` — é só para `list`). */
  summary(f: TokenUsageFilter = {}): TokenUsageSummary {
    const arr = this.filtered(f)
    const byMissionMap = new Map<string, TokenUsageByBucket>()
    const byAgentMap = new Map<string, TokenUsageByBucket>()
    const byModelMap = new Map<string, TokenUsageByBucket>()
    const byDayMap = new Map<string, TokenUsageByBucket>()
    const totals = { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, costUsd: 0, count: 0 }

    for (const r of arr) {
      addToBucket(byMissionMap, r.missionId ?? '(sem missão)', r)
      addToBucket(byAgentMap, r.agentName ?? '(sem agente)', r)
      addToBucket(byModelMap, r.model ?? '(desconhecido)', r)
      addToBucket(byDayMap, new Date(r.createdAt).toISOString().slice(0, 10), r)
      totals.inputTokens += r.inputTokens
      totals.outputTokens += r.outputTokens
      totals.cacheReadTokens += r.cacheReadTokens
      totals.cacheWriteTokens += r.cacheWriteTokens
      totals.costUsd += r.costUsd ?? 0
      totals.count += 1
    }
    const byCostDesc = (m: Map<string, TokenUsageByBucket>) => [...m.values()].sort((a, b) => b.costUsd - a.costUsd)
    return {
      byMission: byCostDesc(byMissionMap),
      byAgent: byCostDesc(byAgentMap),
      byModel: byCostDesc(byModelMap),
      byDay: [...byDayMap.values()].sort((a, b) => a.key.localeCompare(b.key)),
      totals,
    }
  }
}
