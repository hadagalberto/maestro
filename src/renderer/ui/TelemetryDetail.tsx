import type { PaneConfig } from '@shared/types'
import type { TelemetrySnapshot } from '@shared/telemetry'
import { sumPanes } from '../store/telemetryStore'
import { fmtTokens, fmtCost } from './TelemetryBadge'

/** ids da subárvore (self + descendentes) por parentId, ordem estável do grid. */
export function subtreeIds(panes: PaneConfig[], rootId: string): string[] {
  const out = [rootId]
  const byParent = new Map<string, PaneConfig[]>()
  for (const p of panes) {
    if (p.parentId) (byParent.get(p.parentId) ?? byParent.set(p.parentId, []).get(p.parentId)!).push(p)
  }
  const walk = (id: string): void => {
    for (const c of byParent.get(id) ?? []) { out.push(c.id); walk(c.id) }
  }
  walk(rootId)
  return out
}

const nOrDash = (n: number): string => (n > 0 ? fmtTokens(n) : '—')

/**
 * Painel de telemetria detalhado (hover) — molde do cockpit do Overclock:
 * agregado da subárvore (self + sub-agentes) com in/out/cache_read/cache_write/
 * total, seguido de uma linha por pane com in·out·R·W·custo.
 */
export function TelemetryDetail({ pane, panes, snap }: {
  pane: PaneConfig
  panes: PaneConfig[]
  snap: TelemetrySnapshot
}) {
  const ids = subtreeIds(panes, pane.id)
  const rows = ids
    .map((id) => ({ id, pane: panes.find((p) => p.id === id), t: snap[id] }))
    .filter((r) => r.t != null && r.t.source !== 'none')
  if (rows.length === 0) return null

  const agg = sumPanes(snap, ids)
  const total = agg ? agg.tokensIn + agg.cacheRead + agg.cacheWrite + agg.tokensOut : 0
  const hasChildren = rows.length > 1

  return (
    <div
      data-testid={`tele-detail-${pane.id}`}
      className="absolute right-0 top-6 z-30 w-[22rem] rounded border border-zinc-700 bg-zinc-950/95 p-2.5 text-[11px] text-zinc-300 shadow-xl"
    >
      {agg && (
        <div className="mb-2 border-b border-zinc-800 pb-2">
          <div className="mb-1 font-semibold text-zinc-200">
            {hasChildren ? 'Herdado (self + sub-agentes)' : 'Este pane'}
          </div>
          <div className="grid grid-cols-2 gap-x-3 gap-y-0.5 tabular-nums">
            <span className="text-zinc-500">in <span className="text-zinc-200">{agg.tokensIn.toLocaleString('pt-BR')}</span></span>
            <span className="text-zinc-500">out <span className="text-zinc-200">{agg.tokensOut.toLocaleString('pt-BR')}</span></span>
            <span className="text-zinc-500">cache_read <span className="text-zinc-200">{agg.cacheRead.toLocaleString('pt-BR')}</span></span>
            <span className="text-zinc-500">cache_write <span className="text-zinc-200">{agg.cacheWrite.toLocaleString('pt-BR')}</span></span>
          </div>
          <div className="mt-1 flex items-center justify-between border-t border-zinc-800/60 pt-1">
            <span className="text-zinc-400">total <span className="font-semibold text-zinc-100">{total.toLocaleString('pt-BR')}</span></span>
            {agg.costUsd != null && (
              <span className="text-amber-300/90">{fmtCost(agg.costUsd)}{agg.costIncomplete ? '~' : ''}</span>
            )}
          </div>
        </div>
      )}
      <div className="flex flex-col gap-1">
        {rows.map((r) => {
          const t = r.t!
          const label = (r.pane?.name ?? r.id) + (r.id === pane.id ? ' (próprio)' : '')
          if (t.source === 'estimate') {
            return (
              <div key={r.id} className="flex items-center justify-between gap-2 tabular-nums" data-testid={`tele-row-${r.id}`}>
                <span className="min-w-0 truncate text-zinc-400">{label}</span>
                <span className="shrink-0 text-zinc-500">~{fmtTokens(t.tokensOut)} out (estim.)</span>
              </div>
            )
          }
          return (
            <div key={r.id} className="flex items-center justify-between gap-2 tabular-nums" data-testid={`tele-row-${r.id}`}>
              <span className="min-w-0 truncate text-zinc-400">{label}</span>
              <span className="shrink-0 text-zinc-500">
                in <span className="text-zinc-300">{nOrDash(t.tokensIn)}</span>
                {' · '}out <span className="text-zinc-300">{nOrDash(t.tokensOut)}</span>
                {' · '}R <span className="text-zinc-300">{nOrDash(t.cacheRead)}</span>
                {' · '}W <span className="text-zinc-300">{nOrDash(t.cacheWrite)}</span>
                {t.costUsd != null && <span className="text-amber-300/90"> · {fmtCost(t.costUsd)}</span>}
              </span>
            </div>
          )
        })}
      </div>
      {rows.some((r) => r.t!.source !== 'estimate') && (
        <div className="mt-2 border-t border-zinc-800 pt-1 text-[10px] text-zinc-600">
          custo = equivalente API estimado, não cobrança real
        </div>
      )}
    </div>
  )
}
