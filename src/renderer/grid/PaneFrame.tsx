import { useState } from 'react'
import type { PaneConfig } from '@shared/types'
import { useGrid } from '../store/gridStore'
import { useTelemetry } from '../store/telemetryStore'
import { useStatus, findPaneStatus } from '../store/statusStore'
import { useSettings } from '../store/settingsStore'
import { TelemetryBadge } from '../ui/TelemetryBadge'
import { TelemetryDetail } from '../ui/TelemetryDetail'
import { RoleBadge } from '../ui/RoleBadge'
import { TerminalPane } from '../term/TerminalPane'
import { HibernatedPane } from './HibernatedPane'
import { statusColor, statusLabel, type PaneStatus } from '../state/paneLifecycle'

// F8 (Painel + badge) — chip de progresso "3/15" (fiel, quando o StatusService vê tasks
// atribuídas ao pane via paneId) + tooltip com o currentStep heurístico. Sem poluir: some
// quando não há nem tasks nem currentStep detectado (pane comum, sem orquestração por trás).
function PaneProgressBadge({ paneId }: { paneId: string }) {
  const view = useStatus((s) => findPaneStatus(s.snapshot, paneId))
  if (!view) return null
  const hasTasks = view.progress.source === 'tasks' && view.progress.total > 0
  const hasStep = Boolean(view.currentStep)
  if (!hasTasks && !hasStep) return null
  const label = hasTasks ? `${view.progress.done}/${view.progress.total}` : '⋯'
  const title = view.currentStep ? `passo atual: ${view.currentStep}` : 'sem passo atual detectado ainda'
  return (
    <span
      data-testid={`pane-progress-${paneId}`}
      title={title}
      className="shrink-0 rounded-sm bg-zinc-800/70 px-1 text-[10px] tabular-nums text-zinc-400"
    >
      {label}
    </span>
  )
}

// F8 (Painel + badge) — faixa fina (1 linha, truncada) do currentStep no rodapé do pane,
// estilo status bar do Overclock. Toggle em Settings (showStepBar, ligado por padrão).
function PaneStepBar({ paneId }: { paneId: string }) {
  const enabled = useSettings((s) => s.settings.showStepBar ?? true)
  const view = useStatus((s) => findPaneStatus(s.snapshot, paneId))
  if (!enabled || !view?.currentStep) return null
  return (
    <div
      data-testid={`pane-step-${paneId}`}
      title={view.currentStep}
      className="shrink-0 truncate border-t border-zinc-800 bg-zinc-950/80 px-2 py-0.5 text-[10px] text-zinc-500"
    >
      {view.currentStep}
    </div>
  )
}

const DND_TYPE = 'text/maestro-pane'

// Fecha o pane e toda a sua subárvore: marca 'closing', remove do grid e mata os
// PTYs SEM keepScrollback — o main apaga o scrollback (caminho único da F0).
// Compartilhado com a sidebar (AgentTreeView) para uma cascata única.
export function closePaneTree(id: string): void {
  useGrid.getState().setStatus(id, 'closing')
  const ids = useGrid.getState().removePaneTree(id)
  for (const pid of ids) void window.term.invoke('pty:kill', { id: pid })
}

export function PaneFrame({ pane, hidden }: { pane: PaneConfig; hidden: boolean }) {
  const status = useGrid((s) => s.status[pane.id]) ?? 'starting'
  const exitCode = useGrid((s) => s.exited[pane.id])
  const active = useGrid((s) => s.activePaneId === pane.id)
  const maximized = useGrid((s) => s.maximizedId === pane.id)
  const setActive = useGrid((s) => s.setActive)
  const toggleMaximize = useGrid((s) => s.toggleMaximize)
  const setHibernated = useGrid((s) => s.setHibernated)
  const telemetry = useTelemetry((s) => s.byPane[pane.id]) ?? null
  const snap = useTelemetry((s) => s.byPane)
  const panes = useGrid((s) => s.panes)
  // ordinal de exibição (1-based) — rótulo curto e estável de relance, no molde do cockpit
  const ordinal = panes.findIndex((p) => p.id === pane.id) + 1
  const [dragOver, setDragOver] = useState(false)
  const [showDetail, setShowDetail] = useState(false)

  const st: PaneStatus = status
  const dotTitle = st === 'error' && exitCode !== undefined ? `${statusLabel(st)} (code ${exitCode})` : statusLabel(st)

  return (
    <div
      className={`flex min-h-0 min-w-0 flex-col border border-zinc-800 ${active ? 'border-zinc-600' : ''} ${dragOver ? 'ring-1 ring-sky-500' : ''} ${hidden ? 'hidden' : ''}`}
      onClick={() => setActive(pane.id)}
    >
      <div
        draggable
        onDragStart={(e) => { e.dataTransfer.setData(DND_TYPE, pane.id); e.dataTransfer.effectAllowed = 'move' }}
        onDragOver={(e) => { if (e.dataTransfer.types.includes(DND_TYPE)) { e.preventDefault(); setDragOver(true) } }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => {
          setDragOver(false)
          const from = e.dataTransfer.getData(DND_TYPE)
          if (from && from !== pane.id) { e.preventDefault(); useGrid.getState().movePane(from, pane.id) }
        }}
        className="flex h-6 shrink-0 cursor-move select-none items-center gap-1.5 bg-zinc-900 px-2 text-xs"
      >
        <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: statusColor(st) }} title={dotTitle} />
        <RoleBadge role={pane.role} />
        <PaneProgressBadge paneId={pane.id} />
        <span className="flex-1 truncate text-zinc-300">{pane.name}</span>
        {ordinal > 0 && (
          <span
            className="shrink-0 rounded-sm bg-zinc-800/70 px-1 text-[10px] text-zinc-500"
            title={`pane ${ordinal} · id ${pane.id}`}
            data-testid={`pane-ordinal-${pane.id}`}
          >
            pane-{ordinal}
          </span>
        )}
        <span
          className="relative flex shrink-0 items-center gap-1"
          onMouseEnter={() => setShowDetail(true)}
          onMouseLeave={() => setShowDetail(false)}
        >
          <TelemetryBadge t={telemetry} />
          {showDetail && <TelemetryDetail pane={pane} panes={panes} snap={snap} />}
        </span>
        <button
          onClick={(e) => { e.stopPropagation(); toggleMaximize(pane.id) }}
          title={maximized ? 'restaurar' : 'maximizar'}
          className="px-1 text-zinc-500 hover:text-zinc-200"
        >▣</button>
        <button
          onClick={(e) => { e.stopPropagation(); setHibernated(pane.id, !pane.hibernated) }}
          title={pane.hibernated ? 'acordar' : 'hibernar'}
          className="px-1 text-zinc-500 hover:text-zinc-200"
        >{pane.hibernated ? '▶' : '⏾'}</button>
        <button
          onClick={(e) => { e.stopPropagation(); closePaneTree(pane.id) }}
          title="fechar"
          className="px-1 text-zinc-500 hover:text-red-400"
        >×</button>
      </div>
      <div className="min-h-0 min-w-0 flex-1">
        {pane.hibernated ? <HibernatedPane pane={pane} /> : <TerminalPane pane={pane} />}
      </div>
      {!pane.hibernated && <PaneStepBar paneId={pane.id} />}
    </div>
  )
}
