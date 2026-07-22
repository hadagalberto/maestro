import { create } from 'zustand'
import { DEFAULT_CONFIG, type AppConfig } from '@shared/types'

export type TerminalSettings = AppConfig['settings']

// Settings aplicadas do app (fonte/tamanho/scrollback/tema/porta). Hidratado no
// boot com config:get; patch persiste via config:set e atualiza o estado local.
// Selectors: manter refs estáveis (zustand v5 + React 19 — React #185).
interface SettingsState {
  settings: TerminalSettings
  hydrate: (s: TerminalSettings) => void
  patch: (p: Partial<TerminalSettings>) => Promise<void>
}

export const useSettings = create<SettingsState>((set, get) => ({
  settings: DEFAULT_CONFIG.settings,
  hydrate: (settings) => set({ settings }),
  patch: async (p) => {
    await window.term.invoke('config:set', { patch: { settings: p } })
    set({ settings: { ...get().settings, ...p } })
  },
}))
