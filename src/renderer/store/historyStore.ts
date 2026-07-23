// HISTÓRICO — store da aba Histórico (custo/tokens + atividade). history:tokenUsage devolve
// `rows` (MRU, respeita filter.limit) + `summary` (agregado sobre o conjunto filtrado inteiro
// — usado pela série temporal em barras e pelas tabelas por missão/agente/modelo).
import { create } from 'zustand'
import type { TokenUsageFilter, TokenUsageSummary, TokenUsageRow, ActivityFilter, ActivityRow } from '@shared/ipc'

interface HistoryUiStore {
  summary: TokenUsageSummary | null
  rows: TokenUsageRow[]
  activity: ActivityRow[]
  refreshCost: (filter?: TokenUsageFilter) => Promise<void>
  refreshActivity: (filter?: ActivityFilter) => Promise<void>
}

export const useHistory = create<HistoryUiStore>((set) => ({
  summary: null,
  rows: [],
  activity: [],
  refreshCost: async (filter = {}) => {
    const r = await window.term.invoke('history:tokenUsage', filter)
    set({ summary: r.summary, rows: r.rows })
  },
  refreshActivity: async (filter = {}) => {
    const activity = await window.term.invoke('history:activity', filter)
    set({ activity })
  },
}))
