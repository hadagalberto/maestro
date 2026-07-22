import { create } from 'zustand'
import type { PaneConfig, PaneStatus } from '@shared/types'

interface GridState {
  panes: PaneConfig[]
  activePaneId: string | null
  exited: Record<string, number>       // mantido (restart + código no tooltip)
  status: Record<string, PaneStatus>   // ciclo de vida por pane
  maximizedId: string | null           // pane maximizado (não persiste)
  addPane: (p: PaneConfig) => void
  removePane: (id: string) => void
  removePaneTree: (id: string) => string[]
  setActive: (id: string) => void
  setExited: (id: string, code: number) => void
  clearExited: (id: string) => void
  setStatus: (id: string, st: PaneStatus) => void
  movePane: (fromId: string, toId: string) => void
  toggleMaximize: (id: string) => void
  setHibernated: (id: string, hib: boolean) => void
  setResumeId: (id: string, resumeId: string) => void
}

export const useGrid = create<GridState>((set, get) => ({
  panes: [],
  activePaneId: null,
  exited: {},
  status: {},
  maximizedId: null,
  // Idempotente por id: re-hidratação (boot/remount do App sob HMR) não pode duplicar
  // um pane vivo — dois PaneFrame no mesmo PTY viram espelho. Id existente → substitui.
  addPane: (p) => set((s) => ({
    panes: s.panes.some((x) => x.id === p.id)
      ? s.panes.map((x) => (x.id === p.id ? p : x))
      : [...s.panes, p],
    activePaneId: p.id,
  })),
  // idempotente: só reescreve (e dispara persistência) quando o id muda de fato
  setResumeId: (id, resumeId) => set((s) => {
    const p = s.panes.find((x) => x.id === id)
    if (!p || p.resumeId === resumeId) return {}
    return { panes: s.panes.map((x) => (x.id === id ? { ...x, resumeId } : x)) }
  }),
  removePane: (id) => set((s) => {
    const status = { ...s.status }; delete status[id]
    return {
      panes: s.panes.filter((x) => x.id !== id),
      activePaneId: s.activePaneId === id ? null : s.activePaneId,
      maximizedId: s.maximizedId === id ? null : s.maximizedId,
      status,
    }
  }),
  removePaneTree: (id) => {
    const s = get()
    const ids = new Set<string>()
    const visit = (pid: string) => { if (ids.has(pid)) return; ids.add(pid); for (const c of s.panes) if (c.parentId === pid) visit(c.id) }
    visit(id)
    const status = { ...s.status }
    for (const rid of ids) delete status[rid]
    set({
      panes: s.panes.filter((p) => !ids.has(p.id)),
      activePaneId: ids.has(s.activePaneId ?? '') ? null : s.activePaneId,
      maximizedId: ids.has(s.maximizedId ?? '') ? null : s.maximizedId,
      status,
    })
    return [...ids]
  },
  setActive: (activePaneId) => set({ activePaneId }),
  setExited: (id, code) => set((s) => ({ exited: { ...s.exited, [id]: code } })),
  clearExited: (id) => set((s) => { const e = { ...s.exited }; delete e[id]; return { exited: e } }),
  setStatus: (id, st) => set((s) => ({ status: { ...s.status, [id]: st } })),
  // splice: remove `fromId` e reinsere na posição atual de `toId` (ordem = ordem do array)
  movePane: (fromId, toId) => set((s) => {
    if (fromId === toId) return {}
    const from = s.panes.findIndex((p) => p.id === fromId)
    const to = s.panes.findIndex((p) => p.id === toId)
    if (from < 0 || to < 0) return {}
    const panes = [...s.panes]
    const [moved] = panes.splice(from, 1)
    const dest = panes.findIndex((p) => p.id === toId)
    panes.splice(dest, 0, moved)
    return { panes }
  }),
  toggleMaximize: (id) => set((s) => ({ maximizedId: s.maximizedId === id ? null : id })),
  // muta panes[i].hibernated produzindo NOVO array (dispara o effect de persistência de App.tsx)
  setHibernated: (id, hib) => set((s) => ({
    panes: s.panes.map((p) => (p.id === id ? { ...p, hibernated: hib } : p)),
  })),
}))
