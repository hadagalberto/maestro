import { useEffect, useState } from 'react'
import { useMemory } from '../store/memoryStore'

function shortDate(ts: number): string {
  return new Date(ts).toISOString().slice(0, 10)
}

export function MemoryPanel({ onClose, embedded }: { onClose: () => void; embedded?: boolean }) {
  const { facts, filter, refresh, add, remove, setFilter } = useMemory()
  const [draft, setDraft] = useState('')
  const [tagsDraft, setTagsDraft] = useState('')
  useEffect(() => { void refresh() }, [refresh])

  const q = filter.trim().toLowerCase()
  const visible = q
    ? facts.filter((f) => f.text.toLowerCase().includes(q) || f.tags.some((t) => t.includes(q)))
    : facts

  const panel = (
      <div
        className={embedded ? 'flex h-full w-full flex-col text-sm' : 'flex h-full w-[420px] flex-col border-l border-zinc-700 bg-zinc-900 text-sm'}
        onClick={embedded ? undefined : (e) => e.stopPropagation()}
        data-testid="memory-panel"
      >
        <div className="flex items-center border-b border-zinc-800 px-3 py-2">
          <span className="font-medium">Memória</span>
          <span className="ml-1 text-xs text-zinc-500">({facts.length})</span>
          {!embedded && (
            <button onClick={onClose} className="ml-auto text-xs text-zinc-400">fechar</button>
          )}
        </div>
        <div className="border-b border-zinc-800 p-2">
          <input
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="filtrar por texto ou tag…"
            className="w-full rounded bg-zinc-800 px-2 py-0.5 text-xs"
          />
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-2">
          {visible.length === 0 && (
            <div className="px-1 text-xs text-zinc-600">
              {facts.length === 0 ? 'nenhum fato gravado — agentes gravam com memory_write' : 'nenhum fato casa o filtro'}
            </div>
          )}
          {visible.map((f) => (
            <div key={f.id} className="mb-1 rounded bg-zinc-800/50 px-2 py-1">
              <div className="flex items-start gap-2">
                <span className="flex-1 whitespace-pre-wrap break-words">{f.text}</span>
                <button onClick={() => void remove(f.id)} className="text-zinc-600 hover:text-red-400">×</button>
              </div>
              <div className="mt-0.5 flex items-center gap-1 text-[10px] text-zinc-500">
                {f.tags.map((t) => (
                  <span key={t} className="rounded bg-zinc-700 px-1 text-zinc-300">{t}</span>
                ))}
                <span className="ml-auto">{f.author} · {shortDate(f.ts)}</span>
              </div>
            </div>
          ))}
        </div>
        <form
          onSubmit={(e) => { e.preventDefault(); void add(draft, tagsDraft); setDraft(''); setTagsDraft('') }}
          className="flex flex-col gap-1 border-t border-zinc-800 p-2"
        >
          <input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="+ fato" className="rounded bg-zinc-800 px-2 py-0.5 text-xs" />
          <div className="flex gap-1">
            <input
              value={tagsDraft}
              onChange={(e) => setTagsDraft(e.target.value)}
              placeholder="tags (a, b, sempre)"
              className="flex-1 rounded bg-zinc-800 px-2 py-0.5 text-xs"
            />
            <button className="rounded bg-sky-700 px-2 text-xs text-white">add</button>
          </div>
        </form>
      </div>
  )

  if (embedded) return panel
  return (
    <div className="absolute inset-0 z-50 flex justify-end bg-black/40" onClick={onClose}>
      {panel}
    </div>
  )
}
