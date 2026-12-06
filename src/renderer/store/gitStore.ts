import { create } from 'zustand'
import type { GitStatus } from '@shared/git'
import { useProject } from './projectStore'

interface GitStore {
  status: GitStatus | null
  selected: { file: string; staged: boolean } | null
  diff: string
  busy: boolean
  error: string | null
  refresh: () => Promise<void>
  select: (file: string, staged: boolean) => Promise<void>
  stage: (file: string) => Promise<void>
  unstage: (file: string) => Promise<void>
  commit: (message: string) => Promise<boolean>
  push: () => Promise<void>
  suggest: () => Promise<string>
  createPR: (title: string, body: string) => Promise<import('@shared/git').PrResult>
}

let refreshing = 0, selection = 0, projectRevision = 0
const empty = { status: null, selected: null, diff: '', busy: false, error: null }

export const useGit = create<GitStore>((set, get) => {
  async function setStaged(file: string, staged: boolean): Promise<void> {
    const revision = projectRevision
    const result = await window.term.invoke(staged ? 'git:stage' : 'git:unstage', { file })
    if (revision !== projectRevision) return
    if (!result.ok) { set({ error: result.message ?? 'operação Git falhou' }); return }
    await get().refresh()
  }
  return {
    ...empty,
    refresh: async () => {
      const request = ++refreshing
      set({ busy: true, error: null })
      try {
        const status = await window.term.invoke('git:status', undefined)
        if (request === refreshing) set({ status })
      } finally {
        if (request === refreshing) set({ busy: false })
      }
    },
    select: async (file, staged) => {
      const request = ++selection
      set({ selected: { file, staged }, diff: '' })
      const diff = await window.term.invoke('git:diff', { file, staged })
      if (request === selection) set({ diff })
    },
    stage: (file) => setStaged(file, true),
    unstage: (file) => setStaged(file, false),
    commit: async (message) => {
      const revision = projectRevision
      const result = await window.term.invoke('git:commit', { message })
      if (revision !== projectRevision) return false
      if (!result.ok) { set({ error: result.message ?? 'commit falhou' }); return false }
      await get().refresh()
      return true
    },
    push: async () => {
      const revision = projectRevision
      const result = await window.term.invoke('git:push', undefined)
      if (revision !== projectRevision) return
      if (!result.ok) set({ error: result.message ?? 'push falhou' })
      else await get().refresh()
    },
    suggest: async () => {
      const revision = projectRevision
      const result = await window.term.invoke('git:suggestCommit', undefined)
      return revision === projectRevision ? result.message : ''
    },
    createPR: async (title, body) => {
      const revision = projectRevision
      const result = await window.term.invoke('git:createPR', { title, body })
      if (revision === projectRevision && !result.ok) set({ error: result.message ?? 'criar PR falhou' })
      return result
    },
  }
})

useProject.subscribe((next, previous) => {
  if (next.currentProject === previous.currentProject) return
  refreshing++
  selection++
  projectRevision++
  useGit.setState(empty)
})
