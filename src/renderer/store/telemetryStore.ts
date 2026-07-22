import { create } from 'zustand'
import type { PaneTelemetry, TelemetrySnapshot } from '@shared/telemetry'

interface TelemetryState {
  byPane: TelemetrySnapshot
  hydrate: () => Promise<void>
  apply: (snap: TelemetrySnapshot) => void
}

export const useTelemetry = create<TelemetryState>((set) => ({
  byPane: {},
  hydrate: async () => { set({ byPane: await window.term.invoke('telemetry:get', undefined) }) },
  apply: (snap) => set({ byPane: snap }),
}))

// F7 §4.16 — agregação por missão (pane maestro soma mission.paneIds).
export function sumPanes(snap: TelemetrySnapshot, paneIds: string[]): PaneTelemetry | null {
  const items = paneIds.map((id) => snap[id]).filter((t): t is PaneTelemetry => t != null && t.source !== 'none')
  if (items.length === 0) return null

  let tokensIn = 0, cacheRead = 0, cacheWrite = 0, tokensOut = 0
  let costUsd: number | null = null
  let costIncomplete = false
  let anyEstimate = false
  let updatedAt = 0

  for (const t of items) {
    tokensIn += t.tokensIn
    cacheRead += t.cacheRead
    cacheWrite += t.cacheWrite
    tokensOut += t.tokensOut
    if (t.costUsd != null) costUsd = (costUsd ?? 0) + t.costUsd
    if (t.costIncomplete) costIncomplete = true
    if (t.source === 'estimate') anyEstimate = true
    if (t.updatedAt > updatedAt) updatedAt = t.updatedAt
  }

  return {
    paneId: paneIds.join('+'),
    source: anyEstimate ? 'estimate' : (items[0]?.source ?? 'none'),
    tokensIn, cacheRead, cacheWrite, tokensOut, costUsd, costIncomplete, updatedAt,
  }
}
