// F8 (Painel + badge) — "Orquestração": cockpit de orquestração ao vivo, consumindo o
// StatusSnapshot do StatusService (main) via statusStore. Molde de modal do HistoryPanel;
// atualiza sozinho quando o push status:changed chega (App.tsx alimenta o store — este
// componente só lê, nunca recomputa nem faz polling).
import { useState } from 'react'
import type { MissionStatusView, PaneStatusView } from '@shared/status'
import type { Handoff } from '@shared/queen'
import { useStatus } from '../store/statusStore'
import { RoleBadge } from './RoleBadge'
import { missionStatusColor } from './MissionSidebar'
import { statusColor, statusLabel } from '../state/paneLifecycle'
import { fmtTokens, fmtCost } from './TelemetryBadge'

const HANDOFF_STATUS_COLOR: Record<Handoff['status'], string> = {
  done: '#3fb950',
  partial: '#d29922',
  blocked: '#f85149',
}

function GateBanner({ mission }: { mission: MissionStatusView }) {
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)

  async function decide(approve: boolean) {
    setBusy(true)
    try {
      await window.term.invoke('mission:gate', { id: mission.id, approve, note: approve ? undefined : note })
      setNote('')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="mt-1.5 rounded border border-amber-800/60 bg-amber-950/30 p-2" data-testid={`orch-gate-${mission.id}`}>
      <div className="mb-1 text-[11px] font-medium text-amber-300">Gate de aprovação</div>
      {mission.gateReason && (
        <div className="mb-1.5 text-[11px] text-zinc-300" data-testid={`orch-gate-reason-${mission.id}`}>
          {mission.gateReason}
        </div>
      )}
      <input
        value={note}
        onChange={(e) => setNote(e.target.value)}
        placeholder="nota (opcional, p/ rejeição)"
        data-testid={`orch-gate-note-${mission.id}`}
        className="mb-1.5 w-full rounded bg-zinc-800 px-1.5 py-0.5 text-[11px]"
      />
      <div className="flex gap-1.5">
        <button
          type="button"
          disabled={busy}
          onClick={() => void decide(true)}
          data-testid={`orch-gate-approve-${mission.id}`}
          className="rounded bg-green-700 px-2 py-0.5 text-[11px] text-white disabled:opacity-40"
        >
          Aprovar
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => void decide(false)}
          data-testid={`orch-gate-reject-${mission.id}`}
          className="rounded bg-red-800 px-2 py-0.5 text-[11px] text-white disabled:opacity-40"
        >
          Rejeitar
        </button>
      </div>
    </div>
  )
}

function PaneRow({ pane }: { pane: PaneStatusView }) {
  return (
    <div
      className="flex items-center gap-1.5 rounded border border-zinc-800 bg-zinc-950/60 px-2 py-1"
      data-testid={`orch-pane-${pane.paneId}`}
    >
      <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: statusColor(pane.lifecycle) }} title={statusLabel(pane.lifecycle)} />
      <RoleBadge role={pane.role} />
      <span className="min-w-0 flex-1 truncate text-[11px] text-zinc-200">{pane.name}</span>
      {pane.progress.source === 'tasks' && (
        <span className="shrink-0 text-[10px] tabular-nums text-zinc-500" data-testid={`orch-pane-progress-${pane.paneId}`}>
          {pane.progress.done}/{pane.progress.total}
        </span>
      )}
      {pane.currentStep && (
        <span className="min-w-0 max-w-[10rem] truncate text-[10px] text-zinc-500" title={pane.currentStep}>
          {pane.currentStep}
        </span>
      )}
      <span className="shrink-0 text-[10px] tabular-nums text-zinc-600">{fmtTokens(pane.tokens.in + pane.tokens.out)} tok</span>
      {pane.costUsd != null && (
        <span className="shrink-0 text-[10px] tabular-nums text-amber-300/80">{fmtCost(pane.costUsd)}</span>
      )}
    </div>
  )
}

function HandoffRow({ h }: { h: Handoff }) {
  return (
    <div className="rounded border border-zinc-800 bg-zinc-950/40 px-2 py-1" data-testid={`orch-handoff-${h.id}`}>
      <div className="flex items-center gap-1.5">
        <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: HANDOFF_STATUS_COLOR[h.status] }} title={h.status} />
        <span className="min-w-0 flex-1 truncate text-[11px] text-zinc-200">{h.from.agentName}</span>
        <span className="shrink-0 text-[10px] text-zinc-500">{h.status}</span>
      </div>
      <div className="mt-0.5 line-clamp-2 text-[11px] text-zinc-400">{h.summary}</div>
    </div>
  )
}

function MissionCard({ mission }: { mission: MissionStatusView }) {
  const pct = mission.tasks.total > 0 ? Math.round((mission.tasks.done / mission.tasks.total) * 100) : 0
  return (
    <div className="rounded border border-zinc-800 bg-zinc-900/60 p-2.5" data-testid={`orch-mission-${mission.id}`}>
      <div className="flex items-center gap-1.5">
        <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: missionStatusColor[mission.status] }} title={mission.status} />
        <span className="min-w-0 flex-1 truncate text-sm font-medium text-zinc-100">{mission.name}</span>
        {mission.tasks.total > 0 && (
          <span className="shrink-0 text-[10px] tabular-nums text-zinc-500" data-testid={`orch-mission-tasks-${mission.id}`}>
            {mission.tasks.done}/{mission.tasks.total}
          </span>
        )}
        <span className="shrink-0 text-[10px] tabular-nums text-amber-300/80">{fmtCost(mission.custoTotal)}</span>
      </div>
      {mission.tasks.total > 0 && (
        <div className="mt-1 h-1 overflow-hidden rounded-full bg-zinc-800">
          <div className="h-full bg-sky-600" style={{ width: `${pct}%` }} />
        </div>
      )}
      {mission.status === 'gate' && <GateBanner mission={mission} />}
      {mission.panes.length > 0 && (
        <div className="mt-2 space-y-1">
          {mission.panes.map((p) => <PaneRow key={p.paneId} pane={p} />)}
        </div>
      )}
      {mission.handoffsRecentes.length > 0 && (
        <div className="mt-2 space-y-1">
          <div className="text-[10px] uppercase tracking-wide text-zinc-600">Handoffs</div>
          {mission.handoffsRecentes.map((h) => <HandoffRow key={h.id} h={h} />)}
        </div>
      )}
    </div>
  )
}

export function OrchestrationPanel({ onClose }: { onClose: () => void }) {
  const snapshot = useStatus((s) => s.snapshot)
  const totalCost =
    snapshot.missions.reduce((sum, m) => sum + m.custoTotal, 0) +
    snapshot.orphanPanes.reduce((sum, p) => sum + (p.costUsd ?? 0), 0)

  return (
    <div className="absolute inset-0 z-50 flex items-center justify-center bg-black/50" onClick={onClose}>
      <div
        className="flex h-[80vh] w-[56rem] flex-col rounded border border-zinc-700 bg-zinc-900 text-sm"
        onClick={(e) => e.stopPropagation()}
        data-testid="orchestration-panel"
      >
        <div className="flex items-center gap-2 border-b border-zinc-800 px-3 py-2">
          <span className="font-medium" data-testid="orchestration-title">Orquestração</span>
          <button type="button" onClick={onClose} className="ml-auto text-xs text-zinc-400 hover:text-zinc-200">fechar</button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-3" data-testid="orchestration-missions">
          {snapshot.missions.length === 0 ? (
            <div className="px-3 py-6 text-center text-xs text-zinc-600">nenhuma missão ainda</div>
          ) : (
            <div className="space-y-2.5">
              {snapshot.missions.map((m) => <MissionCard key={m.id} mission={m} />)}
            </div>
          )}
        </div>
        <div className="border-t border-zinc-800 px-3 py-1.5 text-xs text-zinc-400" data-testid="orchestration-total-cost">
          custo agregado: <strong className="text-zinc-100">{fmtCost(totalCost)}</strong>
        </div>
      </div>
    </div>
  )
}
