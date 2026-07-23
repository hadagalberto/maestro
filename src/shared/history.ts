// HISTÓRICO — persistência de custo/tokens (TokenUsageRow) + log de atividade (ActivityRow).
// Schema NOSSO, inspirado no modelo de dados do Overclock (tabelas token_usage e
// activity_log_v2) mas com implementação fresca sobre JSONL (ver main/history/jsonlStore.ts
// para a decisão de persistência — nada de dep nativa).

export interface TokenUsageRow {
  id: string
  createdAt: number
  model?: string
  sessionId?: string
  /** null explícito = pane sem missão associada no momento do registro (distinto de "não perguntado"). */
  missionId?: string | null
  agentName?: string
  paneId: string
  inputTokens: number
  outputTokens: number
  cacheReadTokens: number
  cacheWriteTokens: number
  /** null = nenhum modelo precificável nesse pane (mesma semântica de PaneTelemetry.costUsd). */
  costUsd?: number | null
}

export interface TokenUsageFilter {
  missionId?: string
  agentName?: string
  model?: string
  /** epoch ms — só linhas com createdAt >= sinceMs ("desde"). */
  sinceMs?: number
  /** aplica-se só a `rows` da query — `summary` sempre agrega o conjunto filtrado inteiro. */
  limit?: number
}

export interface TokenUsageByBucket {
  key: string
  inputTokens: number
  outputTokens: number
  cacheReadTokens: number
  cacheWriteTokens: number
  costUsd: number
  count: number
}

export interface TokenUsageSummary {
  byMission: TokenUsageByBucket[]
  byAgent: TokenUsageByBucket[]
  byModel: TokenUsageByBucket[]
  /** key = YYYY-MM-DD, ordenado cronologicamente (para a série temporal em barras). */
  byDay: TokenUsageByBucket[]
  totals: { inputTokens: number; outputTokens: number; cacheReadTokens: number; cacheWriteTokens: number; costUsd: number; count: number }
}

export interface TokenUsageQueryResult {
  /** MRU (mais recentes primeiro), respeitando `limit` (default 500). */
  rows: TokenUsageRow[]
  summary: TokenUsageSummary
}

export type ActivityCategory = 'agent' | 'handoff' | 'mission' | 'pane' | 'system'
export type ActivityLevel = 'info' | 'warn' | 'error'

export interface ActivityRow {
  id: string
  ts: number
  category: ActivityCategory
  level: ActivityLevel
  missionId?: string | null
  paneId?: string
  message: string
  metadata?: Record<string, unknown>
}

export interface ActivityFilter {
  category?: ActivityCategory
  level?: ActivityLevel
  missionId?: string
  /** default 200. */
  limit?: number
}
