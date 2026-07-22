// F7 — Telemetria de custo/tokens por pane. Tipos compartilhados main/renderer.
// Ver .maestro-research/specs/F7-telemetria-custo-design.md §4.1.

export type TelemetrySource = 'claude' | 'codex' | 'estimate' | 'none'

export interface PaneTelemetry {
  paneId: string
  source: TelemetrySource
  tokensIn: number        // input_tokens não-cacheados
  cacheRead: number
  cacheWrite: number
  tokensOut: number
  costUsd: number | null  // null = nenhum token de modelo precificável ainda
  costIncomplete: boolean // true = parte dos tokens veio de modelo fora da tabela
  model?: string          // último modelo visto
  sessionFile?: string    // arquivo vinculado atual (debug/tooltip)
  updatedAt: number
}

export type TelemetrySnapshot = Record<string, PaneTelemetry>
