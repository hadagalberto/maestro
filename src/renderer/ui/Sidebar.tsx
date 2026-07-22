import { AgentTreeView } from './AgentTreeView'
import { MissionSidebar } from './MissionSidebar'

export function Sidebar() {
  return (
    <aside className="flex w-56 shrink-0 flex-col overflow-hidden border-r border-zinc-800 text-sm">
      <MissionSidebar />
      <div className="min-h-0 flex-1 overflow-auto">
        <AgentTreeView />
      </div>
    </aside>
  )
}
