import { create } from 'zustand'
import type { MissionTask, MissionView } from '@shared/missions'

interface MissionUiStore {
  missions: MissionView[]
  tasks: MissionTask[]
  activeMissionId: string | null
  refresh: () => Promise<void>
  setActive: (id: string | null) => void
}

export const useMissions = create<MissionUiStore>((set) => ({
  missions: [],
  tasks: [],
  activeMissionId: null,
  refresh: async () => {
    const [missions, tasks] = await Promise.all([
      window.term.invoke('mission:list', undefined),
      window.term.invoke('tasks:list', {}),
    ])
    set({ missions, tasks })
  },
  setActive: (id) => set({ activeMissionId: id }),
}))
