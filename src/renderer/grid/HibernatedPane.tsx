import { useEffect } from 'react'
import type { PaneConfig } from '@shared/types'
import { useGrid } from '../store/gridStore'

// Placeholder de um pane hibernado: PTY morto, scrollback preservado em disco.
// No mount mata o PTY com keepScrollback:true (§4.2) — o handler da F0 NÃO apaga
// o arquivo. No boot com pane já hibernado o kill é no-op seguro (PtyManager.kill
// é `this.ptys.get(id)?.kill()`) e o scrollback fica intacto.
export function HibernatedPane({ pane }: { pane: PaneConfig }) {
  const setStatus = useGrid((s) => s.setStatus)
  const setHibernated = useGrid((s) => s.setHibernated)
  useEffect(() => {
    void window.term.invoke('pty:kill', { id: pane.id, keepScrollback: true })
    setStatus(pane.id, 'hibernated')
  }, [pane.id, setStatus])
  return (
    <div className="flex h-full w-full flex-col items-center justify-center gap-2 bg-zinc-950 text-center">
      <div className="text-sm font-medium text-zinc-300">{pane.name}</div>
      <div className="text-xs text-zinc-500">hibernado — scrollback preservado</div>
      <button
        onClick={() => setHibernated(pane.id, false)}
        className="mt-1 rounded bg-zinc-800 px-3 py-1 text-xs text-zinc-100 hover:bg-zinc-700"
      >▶ Acordar</button>
    </div>
  )
}
