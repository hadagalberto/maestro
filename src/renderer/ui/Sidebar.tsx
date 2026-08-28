import { AgentTreeView } from './AgentTreeView'
import { MissionSidebar } from './MissionSidebar'

export function Sidebar() {
  return (
    <aside className="m-rail text-sm">
      <MissionSidebar />
      <div className="min-h-0 flex-1 overflow-auto border-t border-[var(--m-border)]">
        <div className="px-2 py-1.5 text-[10px] font-medium uppercase tracking-wider text-[var(--m-text-faint)]">
          Agentes
        </div>
        <AgentTreeView />
      </div>
    </aside>
  )
}
