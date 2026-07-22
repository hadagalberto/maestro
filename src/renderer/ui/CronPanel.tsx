import { useEffect } from 'react'
import type { CronJob } from '@shared/recipes'
import { useCron } from '../store/cronStore'

function runStatusIcon(job: CronJob): { icon: string; title: string } {
  const run = job.lastRun
  if (!run) return { icon: '—', title: 'ainda não disparou' }
  const when = new Date(run.at).toLocaleString()
  if (run.skipped) return { icon: '⏭', title: `${when} — pulado (${run.skipped})` }
  if (run.ok) return { icon: '✓', title: `${when} — ok${run.missionId ? ` (missão ${run.missionId})` : ''}` }
  return { icon: '⚠', title: `${when} — erro: ${run.error ?? 'falhou'}` }
}

/** F8 §4.13 — lista de agendamentos: toggle, executar agora, excluir. */
export function CronPanel() {
  const { jobs, refresh, setEnabled, runNow, remove } = useCron()

  useEffect(() => {
    void refresh()
    const off = window.term.onCronChanged(() => void refresh())
    return off
  }, [refresh])

  return (
    <div className="flex min-h-0 flex-1 flex-col" data-testid="cron-panel">
      <div className="min-h-0 flex-1 overflow-y-auto" data-testid="cron-list">
        {jobs.length === 0 && (
          <div className="px-3 py-4 text-center text-xs text-zinc-600">nenhum agendamento</div>
        )}
        {jobs.map((job) => {
          const status = runStatusIcon(job)
          return (
            <div key={job.id} data-testid={`cron-job-${job.id}`} className="flex items-center gap-2 border-b border-zinc-800/60 px-3 py-2">
              <input
                type="checkbox"
                checked={job.enabled}
                data-testid={`cron-toggle-${job.id}`}
                onChange={(e) => void setEnabled(job.id, e.target.checked)}
                title="ativo"
              />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="truncate text-xs font-medium text-zinc-100">{job.name}</span>
                  <code className="text-[10px] text-zinc-500">{job.schedule}</code>
                </div>
                <div className="truncate text-[11px] text-zinc-500" title={job.projectRoot}>{job.projectRoot}</div>
              </div>
              <span data-testid={`cron-run-status-${job.id}`} title={status.title} className="shrink-0 text-sm">
                {status.icon}
              </span>
              <button
                type="button"
                data-testid={`cron-runnow-${job.id}`}
                onClick={() => void runNow(job.id)}
                className="shrink-0 rounded bg-zinc-800 px-2 py-0.5 text-[11px] text-zinc-200"
              >
                executar agora
              </button>
              <button
                type="button"
                data-testid={`cron-delete-${job.id}`}
                onClick={() => void remove(job.id)}
                className="shrink-0 text-zinc-500 hover:text-red-400"
              >
                ×
              </button>
            </div>
          )
        })}
      </div>
      <div className="border-t border-zinc-800 px-3 py-1.5 text-[10px] text-zinc-500">
        Agendamentos rodam apenas com o Maestro aberto.
      </div>
    </div>
  )
}
