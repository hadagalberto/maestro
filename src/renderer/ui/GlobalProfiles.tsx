import { useEffect, useState } from 'react'
import { useProject } from '../store/projectStore'
import type { ProfileEntry } from '@shared/ipc'

// Edita o MAPA CRU de perfis globais (profiles:getGlobal), nunca o Profile resolvido
// do projectStore: o Profile perde `discuss` no merge e omite perfis `disabled` —
// round-trip por ele destruiria esses campos silenciosamente.
// Selectors zustand: manter refs estáveis (zustand v5 + React 19: selector que
// retorna array/objeto novo a cada render entra em loop infinito — React #185).
export function GlobalProfiles({ onClose }: { onClose: () => void }) {
  const apply = useProject((s) => s.apply)
  const [raw, setRaw] = useState<Record<string, ProfileEntry>>({})
  const [id, setId] = useState(''); const [command, setCommand] = useState(''); const [yolo, setYolo] = useState(false)

  useEffect(() => {
    let alive = true
    void window.term.invoke('profiles:getGlobal', undefined).then((m) => { if (alive) setRaw(m) })
    return () => { alive = false }
  }, [])

  async function save() {
    if (!id.trim() || !command.trim()) return
    const next = { ...raw, [id.trim()]: { command: command.trim(), args: [], yolo: yolo || undefined } }
    const s = await window.term.invoke('profiles:setGlobal', { profiles: next })
    setRaw(next); apply(s); setId(''); setCommand(''); setYolo(false)
  }
  async function remove(rid: string) {
    const next = { ...raw }; delete next[rid]
    const s = await window.term.invoke('profiles:setGlobal', { profiles: next })
    setRaw(next); apply(s)
  }
  const entries = Object.entries(raw)
  return (
    <div className="absolute inset-0 z-50 flex items-center justify-center bg-black/50" onClick={onClose}>
      <div className="w-96 rounded border border-zinc-700 bg-zinc-900 p-4 text-sm" onClick={(e) => e.stopPropagation()}>
        <div className="mb-2 font-semibold">Perfis globais</div>
        {entries.length === 0 && <div className="mb-2 text-xs text-zinc-500">nenhum perfil global</div>}
        {entries.map(([rid, e]) => (
          <div key={rid} className="flex items-center gap-2 py-0.5">
            <span className="flex-1">
              {e.name ?? rid} <span className="text-zinc-500">({e.command})</span>
              {e.yolo && <span className="ml-1 text-amber-500" title="todas permissões (yolo)">⚠</span>}
              {e.disabled && <span className="ml-1 text-zinc-500" title="perfil desabilitado">(desabilitado)</span>}
            </span>
            <button onClick={() => remove(rid)} className="text-zinc-500 hover:text-red-400">remover</button>
          </div>
        ))}
        <div className="mt-2 flex gap-1">
          <input value={id} onChange={(e) => setId(e.target.value)} placeholder="id" className="w-24 rounded bg-zinc-800 px-1 py-0.5" />
          <input value={command} onChange={(e) => setCommand(e.target.value)} placeholder="command" className="flex-1 rounded bg-zinc-800 px-1 py-0.5" />
          <button onClick={save} className="rounded bg-sky-600 px-2 text-white">add</button>
        </div>
        <label className="mt-2 flex items-center gap-1 text-xs text-zinc-400" title="inicia o CLI pulando todas as permissões (--dangerously-skip-permissions e equivalentes)">
          <input type="checkbox" checked={yolo} onChange={(e) => setYolo(e.target.checked)} /> ⚠ todas permissões (yolo)
        </label>
        <button onClick={onClose} className="mt-3 text-xs text-zinc-400">fechar</button>
      </div>
    </div>
  )
}
