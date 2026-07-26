import { useEffect, useMemo, useState } from 'react'
import type { MissionTask, TaskState } from '@shared/missions'
import type { Handoff } from '@shared/queen'
import { useMissions } from '../store/missionStore'

const HANDOFF_STATUS_COLOR: Record<Handoff['status'], string> = {
  done: '#3fb950',
  partial: '#d29922',
  blocked: '#f85149',
}

function HandoffsFeed({ missionId }: { missionId: string }) {
  const [handoffs, setHandoffs] = useState<Handoff[]>([])

  useEffect(() => {
    let cancelled = false
    const load = async () => {
      const list = await window.term.invoke('handoffs:list', { missionId, limit: 20 })
      if (!cancelled) setHandoffs(list)
    }
    void load()
    const off = window.term.onHandoffsChanged(() => void load())
    return () => { cancelled = true; off() }
  }, [missionId])

  return (
    <div className="border-t border-zinc-800" data-testid="handoffs-feed">
      <div className="px-3 py-1.5 text-[10px] uppercase tracking-wide text-zinc-500">
        Handoffs
      </div>
      <div className="max-h-48 space-y-1 overflow-y-auto px-2 pb-2">
        {handoffs.length === 0 ? (
          <div className="px-1 py-2 text-center text-[10px] text-zinc-700" data-testid="handoffs-empty">
            nenhum handoff
          </div>
        ) : (
          handoffs.map((h) => (
            <div
              key={h.id}
              data-testid={`handoff-${h.id}`}
              className="rounded border border-zinc-800 bg-zinc-950/60 px-2 py-1.5"
            >
              <div className="flex items-center gap-1.5">
                <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: HANDOFF_STATUS_COLOR[h.status] }} title={h.status} />
                <span className="min-w-0 flex-1 truncate text-[11px] text-zinc-200">{h.from.agentName}</span>
                <span className="shrink-0 text-[10px] text-zinc-500">{h.status}</span>
              </div>
              <div className="mt-0.5 line-clamp-2 text-[11px] text-zinc-400">{h.summary}</div>
            </div>
          ))
        )}
      </div>
    </div>
  )
}

const COLUMNS: TaskState[] = ['todo', 'doing', 'done']

const COLUMN_LABEL: Record<TaskState, string> = {
  todo: 'todo',
  doing: 'doing',
  done: 'done',
}

function TaskCard({ task }: { task: MissionTask }) {
  return (
    <div
      data-testid={`task-card-${task.id}`}
      className="rounded border border-zinc-800 bg-zinc-950/60 px-2 py-1.5"
    >
      <div className="truncate text-xs text-zinc-100">{task.titulo}</div>
      <div className="mt-0.5 truncate text-[10px] text-zinc-500" title={task.autor}>
        {task.autor}
      </div>
    </div>
  )
}

/**
 * Board read-only de tasks (todo/doing/done).
 * Só os agentes movem os itens via MCP; a UI não muta.
 */
export function TasksPanel({ onClose, embedded }: { onClose: () => void; embedded?: boolean }) {
  const missions = useMissions((s) => s.missions)
  const tasks = useMissions((s) => s.tasks)
  const activeMissionId = useMissions((s) => s.activeMissionId)
  const refresh = useMissions((s) => s.refresh)

  // seletor de missão — default = missão ativa
  const [filterId, setFilterId] = useState<string>(() => activeMissionId ?? '')

  useEffect(() => {
    void refresh()
    const off = window.term.onMissionsChanged(() => void refresh())
    return off
  }, [refresh])

  // se a ativa mudar e o seletor ainda estiver vazio, adota a ativa
  useEffect(() => {
    if (!filterId && activeMissionId) setFilterId(activeMissionId)
  }, [activeMissionId, filterId])

  const selectable = useMemo(
    () => missions.filter((m) => m.status !== 'archived'),
    [missions],
  )

  const filtered = useMemo(() => {
    if (!filterId) return []
    return tasks.filter((t) => t.missionId === filterId)
  }, [tasks, filterId])

  const byState = useMemo(() => {
    const map: Record<TaskState, MissionTask[]> = { todo: [], doing: [], done: [] }
    for (const t of filtered) map[t.estado].push(t)
    // ordem estável por createdAt
    for (const k of COLUMNS) {
      map[k].sort((a, b) => a.createdAt - b.createdAt)
    }
    return map
  }, [filtered])

  const panel = (
      <div
        className={embedded ? 'flex h-full w-full flex-col text-sm' : 'flex h-full w-[420px] flex-col border-l border-zinc-700 bg-zinc-900 text-sm'}
        onClick={embedded ? undefined : (e) => e.stopPropagation()}
        data-testid="tasks-panel"
      >
        <div className="flex items-center gap-2 border-b border-zinc-800 px-3 py-2">
          <span className="font-medium">Tasks</span>
          {!embedded && (
            <button type="button" onClick={onClose} className="ml-auto text-xs text-zinc-400">
              fechar
            </button>
          )}
        </div>

        <div className="border-b border-zinc-800 px-3 py-2">
          <label className="mb-1 block text-[10px] uppercase text-zinc-500" htmlFor="tasks-mission-select">
            Missão
          </label>
          <select
            id="tasks-mission-select"
            data-testid="tasks-mission-select"
            value={filterId}
            onChange={(e) => setFilterId(e.target.value)}
            className="w-full rounded bg-zinc-800 px-2 py-1 text-xs text-zinc-200"
          >
            <option value="">— selecione —</option>
            {selectable.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
        </div>

        {!filterId ? (
          <div className="flex flex-1 items-center justify-center px-4 text-xs text-zinc-600">
            selecione uma missão para ver o placar
          </div>
        ) : (
          <div className="grid min-h-0 flex-1 grid-cols-3 gap-px bg-zinc-800" data-testid="tasks-board">
            {COLUMNS.map((col) => {
              const list = byState[col]
              return (
                <div
                  key={col}
                  data-testid={`tasks-col-${col}`}
                  data-count={list.length}
                  className="flex min-h-0 flex-col bg-zinc-900"
                >
                  <div className="flex items-center gap-1 border-b border-zinc-800 px-2 py-1.5">
                    <span className="text-[10px] font-medium uppercase tracking-wide text-zinc-400">
                      {COLUMN_LABEL[col]}
                    </span>
                    <span
                      data-testid={`tasks-count-${col}`}
                      className="ml-auto rounded bg-zinc-800 px-1 text-[10px] tabular-nums text-zinc-400"
                    >
                      {list.length}
                    </span>
                  </div>
                  <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto p-1.5">
                    {list.length === 0 && (
                      <div className="px-1 py-2 text-center text-[10px] text-zinc-700">vazio</div>
                    )}
                    {list.map((t) => (
                      <TaskCard key={t.id} task={t} />
                    ))}
                  </div>
                </div>
              )
            })}
          </div>
        )}

        {filterId && <HandoffsFeed missionId={filterId} />}

        <div className="border-t border-zinc-800 px-3 py-1.5 text-[10px] text-zinc-600">
          só os agentes movem os itens
        </div>
      </div>
  )

  if (embedded) return panel
  return (
    <div className="absolute inset-0 z-50 flex justify-end bg-black/40" onClick={onClose}>
      {panel}
    </div>
  )
}
