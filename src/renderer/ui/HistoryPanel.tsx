// HISTÓRICO — painel com duas abas: Custo (gasto agregado por missão/agente/modelo + série
// temporal em barras CSS, sem lib de chart) e Atividade (timeline dos eventos de ciclo de
// vida, filtro por categoria/nível). Molde do CronPanel/MarketplacePanel (modal + tabs).
import { useEffect, useState } from 'react'
import { useHistory } from '../store/historyStore'
import type { ActivityCategory, ActivityLevel, TokenUsageByBucket } from '@shared/ipc'

type Tab = 'custo' | 'atividade'

const CATEGORY_LABEL: Record<ActivityCategory, string> = { agent: 'agente', handoff: 'handoff', mission: 'missão', pane: 'pane', system: 'sistema' }
const LEVEL_ICON: Record<ActivityLevel, string> = { info: 'ℹ', warn: '⚠', error: '✗' }
const CATEGORIES: ActivityCategory[] = ['agent', 'handoff', 'mission', 'pane', 'system']
const LEVELS: ActivityLevel[] = ['info', 'warn', 'error']

function fmtUsd(v: number): string { return `$${v.toFixed(4)}` }
function fmtTok(v: number): string { return v >= 1000 ? `${(v / 1000).toFixed(1)}k` : String(v) }

function BucketTable({ title, buckets }: { title: string; buckets: TokenUsageByBucket[] }) {
  return (
    <div className="min-w-0 flex-1" data-testid={`history-bucket-${title}`}>
      <div className="pb-1 text-[10px] uppercase tracking-wide text-zinc-600">{title}</div>
      <div className="space-y-0.5">
        {buckets.length === 0 && <div className="text-[11px] text-zinc-600">sem dados</div>}
        {buckets.slice(0, 8).map((b) => (
          <div key={b.key} className="flex items-center gap-2 text-[11px]">
            <span className="min-w-0 flex-1 truncate text-zinc-300" title={b.key}>{b.key}</span>
            <span className="text-zinc-500">{fmtTok(b.inputTokens + b.outputTokens)} tok</span>
            <span className="w-16 text-right text-zinc-200">{fmtUsd(b.costUsd)}</span>
          </div>
        ))}
      </div>
    </div>
  )
}

function DayBars({ buckets }: { buckets: TokenUsageByBucket[] }) {
  const max = Math.max(0.0001, ...buckets.map((b) => b.costUsd))
  return (
    <div data-testid="history-day-bars" className="flex h-24 items-end gap-1 overflow-x-auto">
      {buckets.length === 0 && <div className="text-[11px] text-zinc-600">sem série temporal ainda</div>}
      {buckets.map((b) => (
        <div key={b.key} className="flex flex-col items-center gap-0.5" title={`${b.key}: ${fmtUsd(b.costUsd)}`}>
          <div className="w-3 rounded-t bg-sky-600" style={{ height: `${Math.max(2, (b.costUsd / max) * 80)}px` }} />
          <span className="text-[9px] text-zinc-500">{b.key.slice(5)}</span>
        </div>
      ))}
    </div>
  )
}

export function HistoryPanel({ onClose, embedded }: { onClose: () => void; embedded?: boolean }) {
  const [tab, setTab] = useState<Tab>('custo')
  const { summary, activity, refreshCost, refreshActivity } = useHistory()
  const [category, setCategory] = useState<ActivityCategory | 'all'>('all')
  const [level, setLevel] = useState<ActivityLevel | 'all'>('all')

  const activityFilter = { category: category === 'all' ? undefined : category, level: level === 'all' ? undefined : level }

  useEffect(() => { void refreshCost() }, [refreshCost])
  // eslint-disable-next-line react-hooks/exhaustive-deps -- activityFilter é recriado a cada render; category/level bastam como deps.
  useEffect(() => { void refreshActivity(activityFilter) }, [category, level, refreshActivity])

  useEffect(() => {
    const off = window.term.onHistoryChanged(() => { void refreshCost(); void refreshActivity(activityFilter) })
    return off
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshCost, refreshActivity, category, level])

  const panel = (
      <div
        className={embedded ? 'flex h-full w-full flex-col text-sm' : 'flex h-[75vh] w-[52rem] flex-col rounded border border-zinc-700 bg-zinc-900 text-sm'}
        onClick={embedded ? undefined : (e) => e.stopPropagation()}
        data-testid="history-panel"
      >
        <div className="flex items-center gap-2 border-b border-zinc-800 px-3 py-2">
          <span className="font-medium" data-testid="history-title">Histórico</span>
          {!embedded && (
            <button type="button" onClick={onClose} className="ml-auto text-xs text-zinc-400 hover:text-zinc-200">fechar</button>
          )}
        </div>
        <div className="flex border-b border-zinc-800">
          <button
            type="button"
            data-testid="history-tab-custo"
            onClick={() => setTab('custo')}
            className={`px-3 py-1.5 text-xs ${tab === 'custo' ? 'border-b-2 border-sky-500 text-zinc-100' : 'text-zinc-500'}`}
          >
            Custo
          </button>
          <button
            type="button"
            data-testid="history-tab-atividade"
            onClick={() => setTab('atividade')}
            className={`px-3 py-1.5 text-xs ${tab === 'atividade' ? 'border-b-2 border-sky-500 text-zinc-100' : 'text-zinc-500'}`}
          >
            Atividade
          </button>
        </div>
        {tab === 'custo' ? (
          <div className="min-h-0 flex-1 overflow-y-auto p-3" data-testid="history-cost-tab">
            {!summary || summary.totals.count === 0 ? (
              <div className="px-3 py-4 text-center text-xs text-zinc-600">sem histórico de custo ainda</div>
            ) : (
              <div className="space-y-4">
                <div className="flex items-center gap-4 text-xs text-zinc-400">
                  <span>total: <strong className="text-zinc-100" data-testid="history-total-cost">{fmtUsd(summary.totals.costUsd)}</strong></span>
                  <span>{fmtTok(summary.totals.inputTokens + summary.totals.outputTokens)} tokens</span>
                  <span>{summary.totals.count} pane{summary.totals.count === 1 ? '' : 's'}</span>
                </div>
                <DayBars buckets={summary.byDay} />
                <div className="flex gap-4">
                  <BucketTable title="por missão" buckets={summary.byMission} />
                  <BucketTable title="por agente" buckets={summary.byAgent} />
                  <BucketTable title="por modelo" buckets={summary.byModel} />
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="flex min-h-0 flex-1 flex-col" data-testid="history-activity-tab">
            <div className="flex items-center gap-2 border-b border-zinc-800 px-3 py-1.5">
              <select
                aria-label="categoria"
                data-testid="history-filter-category"
                value={category}
                onChange={(e) => setCategory(e.target.value as ActivityCategory | 'all')}
                className="rounded bg-zinc-800 px-1 py-0.5 text-[11px] text-zinc-200"
              >
                <option value="all">todas categorias</option>
                {CATEGORIES.map((c) => <option key={c} value={c}>{CATEGORY_LABEL[c]}</option>)}
              </select>
              <select
                aria-label="nível"
                data-testid="history-filter-level"
                value={level}
                onChange={(e) => setLevel(e.target.value as ActivityLevel | 'all')}
                className="rounded bg-zinc-800 px-1 py-0.5 text-[11px] text-zinc-200"
              >
                <option value="all">todos níveis</option>
                {LEVELS.map((l) => <option key={l} value={l}>{l}</option>)}
              </select>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto" data-testid="history-activity-list">
              {activity.length === 0 && <div className="px-3 py-4 text-center text-xs text-zinc-600">nenhuma atividade</div>}
              {activity.map((row) => (
                <div key={row.id} data-testid={`activity-${row.id}`} className="flex items-start gap-2 border-b border-zinc-800/60 px-3 py-1.5">
                  <span className="shrink-0 text-xs" title={row.level}>{LEVEL_ICON[row.level]}</span>
                  <span className="shrink-0 rounded bg-zinc-800 px-1 text-[10px] text-zinc-400">{CATEGORY_LABEL[row.category]}</span>
                  <span className="min-w-0 flex-1 truncate text-[11px] text-zinc-300" title={row.message}>{row.message}</span>
                  <span className="shrink-0 text-[10px] text-zinc-600">{new Date(row.ts).toLocaleTimeString()}</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
  )

  if (embedded) return panel
  return (
    <div className="absolute inset-0 z-50 flex items-center justify-center bg-black/50" onClick={onClose}>
      {panel}
    </div>
  )
}
