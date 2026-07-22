import { create } from 'zustand'
import type { CronJob } from '@shared/recipes'

interface CronUiStore {
  jobs: CronJob[]
  refresh: () => Promise<void>
  create: (input: { name: string; schedule: string; action: CronJob['action'] }) => Promise<CronJob[]>
  setEnabled: (id: string, enabled: boolean) => Promise<void>
  runNow: (id: string) => Promise<void>
  remove: (id: string) => Promise<void>
}

export const useCron = create<CronUiStore>((set) => ({
  jobs: [],
  refresh: async () => { set({ jobs: await window.term.invoke('cron:list', undefined) }) },
  create: async (input) => { const list = await window.term.invoke('cron:create', input); set({ jobs: list }); return list },
  setEnabled: async (id, enabled) => { set({ jobs: await window.term.invoke('cron:setEnabled', { id, enabled }) }) },
  // 'agora' dispara e já refaz a lista (lastRun some no store) — cron:runNow não devolve a lista.
  runNow: async (id) => { await window.term.invoke('cron:runNow', { id }); set({ jobs: await window.term.invoke('cron:list', undefined) }) },
  remove: async (id) => { set({ jobs: await window.term.invoke('cron:delete', { id }) }) },
}))
