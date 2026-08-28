import { useState } from 'react'
import { useProject } from '../store/projectStore'
import { ProfilePicker } from './ProfilePicker'
import { AgentCatalog } from './AgentCatalog'
import type { Profile } from '@shared/ipc'

export function Toolbar({ onPickProfile, pickerOpen, setPickerOpen, onOpenRecipes, compact }: {
  onPickProfile: (p: Profile) => void
  pickerOpen: boolean
  setPickerOpen: (open: boolean) => void
  onOpenRecipes?: () => void
  /** embutido na topbar do cockpit (sem barra própria) */
  compact?: boolean
}) {
  const profiles = useProject((s) => s.profiles)
  const defaultProfileId = useProject((s) => s.defaultProfile)
  const def = defaultProfileId ? profiles.find((p) => p.id === defaultProfileId) ?? null : null
  const [showCatalog, setShowCatalog] = useState(false)
  return (
    <div className={`relative flex items-center gap-1.5 ${compact ? '' : 'border-b border-[var(--m-border)] px-3 py-1.5'}`}>
      <button type="button" onClick={() => setShowCatalog(true)} className="m-btn">
        Agentes
      </button>
      {onOpenRecipes && (
        <button type="button" onClick={onOpenRecipes} className="m-btn">
          Receitas
        </button>
      )}
      {def ? (
        <span className="flex items-center gap-1">
          <button type="button" onClick={() => onPickProfile(def)} title={`abrir terminal padrão do projeto (${def.command})`}
            className="m-btn m-btn-primary">+ {def.name}</button>
          <button type="button" onClick={() => setPickerOpen(!pickerOpen)} aria-label="escolher outro perfil"
            className="m-btn m-btn-ghost px-1">▾</button>
        </span>
      ) : (
        <button type="button" onClick={() => setPickerOpen(!pickerOpen)} className="m-btn m-btn-primary">+ terminal</button>
      )}
      {pickerOpen && <ProfilePicker onPick={(p) => { setPickerOpen(false); onPickProfile(p) }} onClose={() => setPickerOpen(false)} />}
      {showCatalog && <AgentCatalog onClose={() => setShowCatalog(false)} />}
    </div>
  )
}
