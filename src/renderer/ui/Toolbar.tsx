import { useGrid } from '../store/gridStore'
import { useProject } from '../store/projectStore'
import { ProfilePicker } from './ProfilePicker'
import type { LayoutKind } from '@shared/types'
import type { Profile } from '@shared/ipc'

const layouts: { key: LayoutKind; label: string }[] = [
  { key: 'two', label: '2' }, { key: 'three', label: '3' }, { key: 'quad', label: '2x2' },
]

export function Toolbar({ onPickProfile, pickerOpen, setPickerOpen }: {
  onPickProfile: (p: Profile) => void
  pickerOpen: boolean
  setPickerOpen: (open: boolean) => void
}) {
  const active = useGrid((s) => s.activeLayout)
  const setLayout = useGrid((s) => s.setLayout)
  const profiles = useProject((s) => s.profiles)
  const defaultProfileId = useProject((s) => s.defaultProfile)
  const def = defaultProfileId ? profiles.find((p) => p.id === defaultProfileId) ?? null : null
  return (
    <div className="relative flex items-center gap-2 border-b border-zinc-800 px-3 py-1.5">
      <span className="text-xs text-zinc-400">Layout</span>
      {layouts.map((l) => (
        <button key={l.key} onClick={() => setLayout(l.key)}
          className={`rounded px-2 py-0.5 text-xs ${active === l.key ? 'bg-sky-600 text-white' : 'bg-zinc-800 text-zinc-300'}`}>{l.label}</button>
      ))}
      {def ? (
        <span className="ml-auto flex items-center gap-1">
          <button onClick={() => onPickProfile(def)} title={`abrir terminal padrão do projeto (${def.command})`}
            className="rounded bg-zinc-800 px-2 py-0.5 text-xs text-zinc-200">+ {def.name}</button>
          <button onClick={() => setPickerOpen(!pickerOpen)} aria-label="escolher outro perfil"
            className="rounded bg-zinc-800 px-1 py-0.5 text-xs text-zinc-400">▾</button>
        </span>
      ) : (
        <button onClick={() => setPickerOpen(!pickerOpen)} className="ml-auto rounded bg-zinc-800 px-2 py-0.5 text-xs text-zinc-200">+ terminal</button>
      )}
      {pickerOpen && <ProfilePicker onPick={(p) => { setPickerOpen(false); onPickProfile(p) }} onClose={() => setPickerOpen(false)} />}
    </div>
  )
}
