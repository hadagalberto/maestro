import { create } from 'zustand'
import type { FileContent, SearchFileResult, SearchOptions } from '@shared/files'
import { useProject } from './projectStore'
import { ipcErrorMessage } from '../util/ipcErrorMessage'

interface FilesStore {
  files: string[]
  loaded: boolean
  viewer: FileContent | null
  results: SearchFileResult[]
  searching: boolean
  searchError: string | null
  loadFiles: () => Promise<void>
  openFile: (path: string) => Promise<void>
  closeViewer: () => void
  search: (query: string, opts: SearchOptions) => Promise<void>
}

let listing = 0, reading = 0, searching = 0
const empty = { files: [], loaded: false, viewer: null, results: [], searching: false, searchError: null }

export const useFiles = create<FilesStore>((set) => ({
  ...empty,
  loadFiles: async () => {
    const request = ++listing
    const files = await window.term.invoke('files:list', undefined)
    if (request === listing) set({ files, loaded: true })
  },
  openFile: async (path) => {
    const request = ++reading
    const viewer = await window.term.invoke('files:read', { path })
    if (request === reading) set({ viewer })
  },
  closeViewer: () => { reading++; set({ viewer: null }) },
  search: async (query, opts) => {
    const request = ++searching
    set({ searching: true, searchError: null })
    try {
      const results = await window.term.invoke('files:search', { query, opts })
      if (request === searching) set({ results })
    } catch (error) {
      if (request === searching) set({ results: [], searchError: ipcErrorMessage(error, 'Não foi possível buscar nos arquivos.') })
    } finally {
      if (request === searching) set({ searching: false })
    }
  },
}))

useProject.subscribe((next, previous) => {
  if (next.currentProject === previous.currentProject) return
  listing++
  reading++
  searching++
  useFiles.setState(empty)
})
