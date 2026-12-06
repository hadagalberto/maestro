import { useState } from 'react'
import { useProject } from '../store/projectStore'
import { basename } from '../util/basename'
import { ipcErrorMessage } from '../util/ipcErrorMessage'

export function ProjectBar() {
  const current = useProject((s) => s.currentProject)
  const recent = useProject((s) => s.recentProjects)
  const apply = useProject((s) => s.apply)
  const [open, setOpen] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function openProject(path?: string) {
    setError(null)
    try {
      const state = path === undefined
        ? await window.term.invoke('project:open', undefined)
        : await window.term.invoke('project:openPath', { path })
      if (state) apply(state)
      setOpen(false)
    } catch (cause) {
      setError(ipcErrorMessage(cause, 'Não foi possível abrir o projeto.'))
    }
  }

  return (
    <div className="relative flex items-center gap-1">
      <button type="button" onClick={() => setOpen((v) => !v)} className="m-btn max-w-[14rem] truncate">
        <span className="text-[var(--m-text-faint)]">proj</span>
        <span className="truncate text-[var(--m-text)]">{current ? basename(current) : 'Abrir projeto'}</span>
        <span className="text-[var(--m-text-faint)]">▾</span>
      </button>
      {open && (
        <div className="m-modal absolute left-0 top-8 z-50 w-72 p-1 shadow-xl" onMouseLeave={() => setOpen(false)}>
          <button type="button" onClick={() => void openProject()} className="block w-full rounded px-2 py-1.5 text-left text-sm text-[var(--m-text)] hover:bg-[var(--m-bg-hover)]">Abrir pasta…</button>
          {error && <p role="alert" className="px-2 py-1 text-xs text-red-300">{error}</p>}
          {recent.length > 0 && <div className="mt-1 border-t border-[var(--m-border)] px-2 py-1 text-[10px] uppercase tracking-wide text-[var(--m-text-faint)]">Recentes</div>}
          {recent.map((p) => (
            <button key={p} type="button" onClick={() => void openProject(p)} className="block w-full truncate rounded px-2 py-1 text-left text-xs text-[var(--m-text-dim)] hover:bg-[var(--m-bg-hover)] hover:text-[var(--m-text)]" title={p}>{basename(p)}</button>
          ))}
        </div>
      )}
    </div>
  )
}
