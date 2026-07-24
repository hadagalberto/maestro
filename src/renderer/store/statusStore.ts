// F8 (Painel + badge) — store do StatusSnapshot agregado pelo StatusService (main). Hidratado
// no boot via status:get; atualizações ao vivo chegam pelo push status:changed (debounced
// ~500ms no main) — mesmo par hydrate+apply de telemetryStore. Consumido pelo badge/faixa de
// step no PaneFrame, pela barra fina da MissionSidebar e pelo painel Orquestração.
import { create } from 'zustand'
import type { StatusSnapshot, PaneStatusView } from '@shared/status'

interface StatusUiStore {
  snapshot: StatusSnapshot
  hydrate: () => Promise<void>
  apply: (snap: StatusSnapshot) => void
}

const EMPTY_SNAPSHOT: StatusSnapshot = { missions: [], orphanPanes: [] }

export const useStatus = create<StatusUiStore>((set) => ({
  snapshot: EMPTY_SNAPSHOT,
  hydrate: async () => { set({ snapshot: await window.term.invoke('status:get', undefined) }) },
  apply: (snap) => set({ snapshot: snap }),
}))

/** Acha a PaneStatusView de um pane em qualquer missão ou entre os órfãos — evita cada
 *  consumidor (PaneFrame, etc.) repetir a busca linear pelas duas listas do snapshot. */
export function findPaneStatus(snap: StatusSnapshot, paneId: string): PaneStatusView | undefined {
  for (const m of snap.missions) {
    const p = m.panes.find((pp) => pp.paneId === paneId)
    if (p) return p
  }
  return snap.orphanPanes.find((p) => p.paneId === paneId)
}
