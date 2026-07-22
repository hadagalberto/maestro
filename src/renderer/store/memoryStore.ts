import { create } from 'zustand'
import type { MemoryFact } from '@shared/memory'

interface MemoryUiStore {
  facts: MemoryFact[]
  filter: string
  refresh: () => Promise<void>
  add: (text: string, tagsCsv: string) => Promise<void>
  remove: (id: string) => Promise<void>
  setFilter: (f: string) => void
}

function parseTagsCsv(csv: string): string[] {
  return csv.split(',').map((t) => t.trim()).filter(Boolean)
}

export const useMemory = create<MemoryUiStore>((set) => ({
  facts: [],
  filter: '',
  refresh: async () => { set({ facts: await window.term.invoke('memory:list', undefined) }) },
  add: async (text, tagsCsv) => {
    if (!text.trim()) return
    const tags = parseTagsCsv(tagsCsv)
    set({ facts: await window.term.invoke('memory:write', { text, tags: tags.length ? tags : undefined }) })
  },
  remove: async (id) => { set({ facts: await window.term.invoke('memory:delete', { id }) }) },
  setFilter: (filter) => set({ filter }),
}))
