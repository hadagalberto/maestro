import { useEffect, useState } from 'react'
import type { MissionStatus, MissionView } from '@shared/missions'
import { useMissions } from '../store/missionStore'
import { useGrid } from '../store/gridStore'
import { useProject } from '../store/projectStore'
import { useStatus } from '../store/statusStore'
import { closePaneTree } from '../grid/PaneFrame'
import { paneFromProfile } from '../missions/paneFromProfile'
import { MissionWizard, squadPreamble } from './MissionWizard'

/** Paleta de status de missão (paridade com dots de agente / AgentTreeView). */
export const missionStatusColor: Record<MissionStatus, string> = {
  draft: '#71717a',
  running: '#3fb950',
  gate: '#d29922',
  done: '#58a6ff',
  archived: '#52525b',
}

const statusLabel: Record<MissionStatus, string> = {
  draft: 'rascunho',
  running: 'em execução',
  gate: 'gate',
  done: 'concluída',
  archived: 'arquivada',
}

type ArchivePrompt = {
  id: string
  paneCount: number
  /** true = segundo modal (worktree sujo / git recusou) */
  forceMode: boolean
  message?: string
}

export function MissionSidebar() {
  const missions = useMissions((s) => s.missions)
  const tasks = useMissions((s) => s.tasks)
  const activeMissionId = useMissions((s) => s.activeMissionId)
  const setActive = useMissions((s) => s.setActive)
  const refresh = useMissions((s) => s.refresh)
  const statusSnapshot = useStatus((s) => s.snapshot)

  const [showArchived, setShowArchived] = useState(false)
  const [showWizard, setShowWizard] = useState(false)
  const [menuId, setMenuId] = useState<string | null>(null)
  const [archivePrompt, setArchivePrompt] = useState<ArchivePrompt | null>(null)
  const [archiving, setArchiving] = useState(false)
  const [gateNote, setGateNote] = useState<Record<string, string>>({})
  const [gateBusy, setGateBusy] = useState<string | null>(null)

  async function decideGate(id: string, approve: boolean) {
    setGateBusy(id)
    try {
      await window.term.invoke('mission:gate', { id, approve, note: gateNote[id] })
      setGateNote((n) => { const c = { ...n }; delete c[id]; return c })
      void refresh()
    } finally {
      setGateBusy(null)
    }
  }

  useEffect(() => {
    void refresh()
    const off = window.term.onMissionsChanged(() => void refresh())
    return off
  }, [refresh])

  const visible = missions.filter((m) => showArchived || m.status !== 'archived')

  // F8 (Painel + badge) — prefere o snapshot do StatusService (fonte única já usada pelo
  // painel Orquestração); fallback pro cálculo local se a missão ainda não aparece nele
  // (ex.: hidratação em ordens diferentes, ou missão sem pane vivo ainda).
  function taskCounts(missionId: string): { done: number; total: number } {
    const fromStatus = statusSnapshot.missions.find((m) => m.id === missionId)
    if (fromStatus) return fromStatus.tasks
    const mt = tasks.filter((t) => t.missionId === missionId)
    return { done: mt.filter((t) => t.estado === 'done').length, total: mt.length }
  }

  function onSelect(m: MissionView) {
    setActive(activeMissionId === m.id ? null : m.id)
    setMenuId(null)
  }

  /** true se a missão tem um pane orquestrador vivo no grid. */
  function hasLiveMaestro(m: MissionView): boolean {
    const g = useGrid.getState()
    return g.panes.some((p) => p.missionId === m.id && p.role === 'orchestrator' && g.exited[p.id] === undefined)
  }

  /**
   * Relança o maestro de uma missão squad: respawna o pane do orquestrador
   * (perfil persistido na criação; fallback: 1º perfil com role orchestrator)
   * anexado à missão, re-injetando o preâmbulo — que já instrui o re-sync
   * via handoff_list antes de delegar (workers órfãos podem estar abertos).
   */
  async function relaunchMaestro(m: MissionView) {
    setMenuId(null)
    const proj = useProject.getState()
    const profile =
      (m.maestroProfileId ? proj.profiles.find((p) => p.id === m.maestroProfileId) : undefined) ??
      proj.profiles.find((p) => p.role === 'orchestrator')
    if (!profile) return
    const pane = paneFromProfile(profile, {
      projectRoot: proj.currentProject,
      mission: { id: m.id, worktreePath: m.worktreePath },
    })
    useGrid.getState().addPane(pane)
    await window.term.invoke('mission:attachPane', { missionId: m.id, paneId: pane.id })
    void window.term.invoke('mission:injectBriefing', {
      paneId: pane.id,
      briefing: squadPreamble(m.roster ?? [], m.intake),
    })
    void refresh()
  }

  function startArchive(m: MissionView) {
    setMenuId(null)
    setArchivePrompt({ id: m.id, paneCount: m.paneIds.length, forceMode: false })
  }

  async function confirmArchive(force?: boolean) {
    if (!archivePrompt) return
    setArchiving(true)
    try {
      const r = await window.term.invoke('mission:archive', { id: archivePrompt.id, force })
      if (!r.ok) {
        setArchivePrompt({
          id: archivePrompt.id,
          paneCount: archivePrompt.paneCount,
          forceMode: true,
          message: r.message,
        })
        return
      }
      // Fecha panes da missão (mesmo padrão do modal de troca de projeto / closePaneTree)
      for (const paneId of r.paneIds) {
        if (useGrid.getState().panes.some((p) => p.id === paneId)) closePaneTree(paneId)
      }
      if (useMissions.getState().activeMissionId === archivePrompt.id) setActive(null)
      setArchivePrompt(null)
      void refresh()
    } finally {
      setArchiving(false)
    }
  }

  return (
    <div className="shrink-0 p-2">
      <div className="mb-2 flex items-center gap-1">
        <div className="flex-1 text-[10px] font-medium uppercase tracking-wider text-[var(--m-text-faint)]">Missões</div>
        <button
          type="button"
          onClick={() => setShowWizard(true)}
          className="m-btn m-btn-primary !py-0.5 !text-[10px]"
        >
          + Nova
        </button>
      </div>

      {visible.length === 0 && (
        <div className="text-xs text-[var(--m-text-faint)]">nenhuma missão</div>
      )}

      <div className="space-y-0.5">
        {visible.map((m) => {
          const { done, total } = taskCounts(m.id)
          const active = activeMissionId === m.id
          return (
            <div key={m.id} className="relative">
              <div
                role="button"
                tabIndex={0}
                onClick={() => onSelect(m)}
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect(m) } }}
                className={`flex cursor-pointer items-center gap-1.5 rounded-[var(--m-radius-sm)] px-1.5 py-1 ${active ? 'bg-[var(--m-accent-soft)] ring-1 ring-[var(--m-accent-ring)]' : 'hover:bg-[var(--m-bg-hover)]'}`}
              >
                <span
                  className="h-2 w-2 shrink-0 rounded-full"
                  style={{ background: missionStatusColor[m.status] }}
                  title={statusLabel[m.status]}
                  data-status={m.status}
                />
                <span className="min-w-0 flex-1 truncate text-xs">{m.name}</span>
                {m.worktreePath != null && (
                  <span
                    className={`shrink-0 text-[11px] ${m.worktreeMissing ? 'text-red-400' : 'text-zinc-500'}`}
                    title={m.worktreeMissing ? `worktree ausente: ${m.worktreePath}` : m.worktreePath}
                    data-testid={`worktree-badge-${m.id}`}
                  >
                    ⎇
                  </span>
                )}
                {total > 0 && (
                  <span className="shrink-0 text-[10px] tabular-nums text-zinc-500" title="tasks done/total">
                    {done}/{total}
                  </span>
                )}
                {m.status !== 'archived' && (
                  <button
                    type="button"
                    aria-label={`menu ${m.name}`}
                    onClick={(e) => { e.stopPropagation(); setMenuId(menuId === m.id ? null : m.id) }}
                    className="shrink-0 px-0.5 text-zinc-600 hover:text-zinc-300"
                  >
                    ⋯
                  </button>
                )}
              </div>
              {total > 0 && (
                <div
                  className="mx-1.5 mb-1 h-0.5 overflow-hidden rounded-full bg-zinc-800"
                  data-testid={`mission-progress-bar-${m.id}`}
                  data-done={done}
                  data-total={total}
                >
                  <div className="h-full bg-sky-600" style={{ width: `${Math.round((done / total) * 100)}%` }} />
                </div>
              )}
              {menuId === m.id && (
                <div className="absolute right-0 z-20 mt-0.5 min-w-[7rem] rounded border border-zinc-700 bg-zinc-900 py-0.5 shadow-lg">
                  {m.mode === 'squad' && !hasLiveMaestro(m) && (
                    <button
                      type="button"
                      data-testid={`relaunch-maestro-${m.id}`}
                      onClick={(e) => { e.stopPropagation(); void relaunchMaestro(m) }}
                      className="block w-full px-2 py-1 text-left text-xs text-zinc-200 hover:bg-zinc-800"
                    >
                      Relançar maestro
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={(e) => { e.stopPropagation(); startArchive(m) }}
                    className="block w-full px-2 py-1 text-left text-xs text-zinc-200 hover:bg-zinc-800"
                  >
                    Arquivar
                  </button>
                </div>
              )}
              {m.status === 'gate' && (
                <div
                  className="mt-1 rounded border border-amber-800/60 bg-amber-950/30 p-2"
                  data-testid={`gate-banner-${m.id}`}
                >
                  <div className="mb-1 text-[11px] font-medium text-amber-300">
                    Gate de aprovação
                  </div>
                  {m.gateReason && (
                    <div className="mb-1.5 text-[11px] text-zinc-300" data-testid={`gate-reason-${m.id}`}>
                      {m.gateReason}
                    </div>
                  )}
                  <input
                    value={gateNote[m.id] ?? ''}
                    onChange={(e) => setGateNote((n) => ({ ...n, [m.id]: e.target.value }))}
                    placeholder="nota (opcional, p/ rejeição)"
                    data-testid={`gate-note-${m.id}`}
                    className="mb-1.5 w-full rounded bg-zinc-800 px-1.5 py-0.5 text-[11px]"
                  />
                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      disabled={gateBusy === m.id}
                      onClick={() => void decideGate(m.id, true)}
                      data-testid={`gate-approve-${m.id}`}
                      className="rounded bg-green-700 px-2 py-0.5 text-[11px] text-white disabled:opacity-40"
                    >
                      Aprovar
                    </button>
                    <button
                      type="button"
                      disabled={gateBusy === m.id}
                      onClick={() => void decideGate(m.id, false)}
                      data-testid={`gate-reject-${m.id}`}
                      className="rounded bg-red-800 px-2 py-0.5 text-[11px] text-white disabled:opacity-40"
                    >
                      Rejeitar
                    </button>
                  </div>
                </div>
              )}
            </div>
          )
        })}
      </div>

      {missions.some((m) => m.status === 'archived') && (
        <button
          type="button"
          onClick={() => setShowArchived((v) => !v)}
          className="mt-1.5 text-[10px] text-zinc-500 hover:text-zinc-300"
        >
          {showArchived ? 'ocultar arquivadas' : 'mostrar arquivadas'}
        </button>
      )}

      {showWizard && <MissionWizard onClose={() => setShowWizard(false)} />}

      {archivePrompt && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50">
          <div className="w-96 rounded border border-zinc-700 bg-zinc-900 p-4 text-sm">
            {archivePrompt.forceMode ? (
              <>
                <div className="mb-2 font-semibold">Não foi possível remover o worktree</div>
                <div className="mb-3 text-xs text-zinc-400">
                  {archivePrompt.message ?? 'O worktree tem mudanças locais. Forçar a remoção?'}
                </div>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    disabled={archiving}
                    onClick={() => setArchivePrompt(null)}
                    className="rounded bg-zinc-800 px-2 py-0.5 text-zinc-200"
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    disabled={archiving}
                    onClick={() => void confirmArchive(true)}
                    className="rounded bg-red-700 px-2 py-0.5 text-white"
                  >
                    Forçar
                  </button>
                </div>
              </>
            ) : (
              <>
                <div className="mb-2 font-semibold">Arquivar missão?</div>
                <div className="mb-3 text-xs text-zinc-400">
                  Remove o worktree e fecha {archivePrompt.paneCount} terminal(is) da missão.
                </div>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    disabled={archiving}
                    onClick={() => setArchivePrompt(null)}
                    className="rounded bg-zinc-800 px-2 py-0.5 text-zinc-200"
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    disabled={archiving}
                    onClick={() => void confirmArchive(false)}
                    className="rounded bg-red-700 px-2 py-0.5 text-white"
                  >
                    Arquivar
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
