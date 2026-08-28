import { useState } from 'react'
import { useProject } from '../store/projectStore'
import { basename } from '../util/basename'

export function ProjectBar() {
  const current = useProject((s) => s.currentProject)
  const recent = useProject((s) => s.recentProjects)
  const apply = useProject((s) => s.apply)
  const [open, setOpen] = useState(false)

  async function openDialog() {
    const s = await window.term.invoke('project:open', undefined)
    if (s) apply(s); setOpen(false)
  }
  async function openPath(p: string) {
    const s = await window.term.invoke('project:openPath', { path: p })
    apply(s); setOpen(false)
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
          <button type="button" onClick={openDialog} className="block w-full rounded px-2 py-1.5 text-left text-sm text-[var(--m-text)] hover:bg-[var(--m-bg-hover)]">Abrir pasta…</button>
          {recent.length > 0 && <div className="mt-1 border-t border-[var(--m-border)] px-2 py-1 text-[10px] uppercase tracking-wide text-[var(--m-text-faint)]">Recentes</div>}
          {recent.map((p) => (
            <button key={p} type="button" onClick={() => openPath(p)} className="block w-full truncate rounded px-2 py-1 text-left text-xs text-[var(--m-text-dim)] hover:bg-[var(--m-bg-hover)] hover:text-[var(--m-text)]" title={p}>{basename(p)}</button>
          ))}
        </div>
      )}
    </div>
  )
}
