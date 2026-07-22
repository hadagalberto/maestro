import { useGrid } from '../store/gridStore'
import { useTelemetry } from '../store/telemetryStore'
import type { PaneConfig, PaneStatus } from '@shared/types'
import { statusColor, statusLabel } from '../state/paneLifecycle'
import { closePaneTree } from '../grid/PaneFrame'
import { TelemetryBadge } from './TelemetryBadge'

export function AgentTreeView() {
  const panes = useGrid((s) => s.panes)
  const exited = useGrid((s) => s.exited)
  const statusMap = useGrid((s) => s.status)
  const active = useGrid((s) => s.activePaneId)
  const setActive = useGrid((s) => s.setActive)
  const telemetry = useTelemetry((s) => s.byPane)

  const ids = new Set(panes.map((p) => p.id))
  const childrenOf = (pid: string | undefined) => panes.filter((p) => (p.parentId && ids.has(p.parentId) ? p.parentId : undefined) === pid)

  const visited = new Set<string>()
  const row = (p: PaneConfig, depth: number) => {
    if (visited.has(p.id)) return null
    visited.add(p.id)
    // status explícito quando existe; senão deriva do exit code (restore/boot)
    const st: PaneStatus = statusMap[p.id] ?? (exited[p.id] !== undefined ? (exited[p.id] === 0 ? 'done' : 'error') : 'starting')
    const title = st === 'error' && exited[p.id] !== undefined ? `${statusLabel(st)} (code ${exited[p.id]})` : statusLabel(st)
    return (
      <div key={p.id}>
        <div onClick={() => setActive(p.id)}
          className={`flex items-center gap-2 rounded px-2 py-1 ${active === p.id ? 'bg-zinc-800' : ''}`}
          style={{ paddingLeft: 8 + depth * 14 }}>
          <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: statusColor(st) }} title={title} />
          <span className="flex-1 truncate">{p.name}</span>
          <TelemetryBadge t={telemetry[p.id] ?? null} />
          <button onClick={(e) => { e.stopPropagation(); closePaneTree(p.id) }} className="text-zinc-500 hover:text-red-400">×</button>
        </div>
        {childrenOf(p.id).map((c) => row(c, depth + 1))}
      </div>
    )
  }

  // Chrome da sidebar (aside/width/borda) fica em Sidebar.tsx, que compõe
  // MissionSidebar + AgentTreeView (§4.12).
  return (
    <div className="p-2 text-sm">
      <div className="mb-2 text-xs uppercase tracking-wide text-zinc-500">Agentes</div>
      {panes.length === 0 && <div className="text-xs text-zinc-600">nenhum terminal</div>}
      {childrenOf(undefined).map((p) => row(p, 0))}
    </div>
  )
}
