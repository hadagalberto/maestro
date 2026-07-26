// Mídia — geração de imagem/vídeo/voz via tools MCP (molde do ProvidersPanel/Overclock):
// 4 providers fixos (imagem: Google/OpenAI; vídeo: Replicate; áudio: ElevenLabs), cada um
// com flag de habilitado + campo de key write-only. A key NUNCA volta do main — só o flag
// hasKey. Cada card mostra a tool MCP correspondente para o agente usar.

import { useCallback, useEffect, useState } from 'react'
import type { MediaProviderId, MediaProviderView } from '@shared/ipc'

function ProviderCard({
  p, onSetEnabled, onSetKey, onClearKey,
}: {
  p: MediaProviderView
  onSetEnabled: (id: MediaProviderId, enabled: boolean) => void
  onSetKey: (id: MediaProviderId, key: string) => void
  onClearKey: (id: MediaProviderId) => void
}) {
  const [key, setKey] = useState('')

  return (
    <div className="border-b border-zinc-800/60 px-3 py-2" data-testid={`media-provider-${p.id}`}>
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-xs font-medium text-zinc-100">{p.label}</span>
        <span className="rounded bg-zinc-800 px-1 text-[10px] uppercase text-zinc-400">{p.modality}</span>
        <code className="rounded bg-zinc-800 px-1 text-[10px] text-sky-400">{p.tool}</code>
        <span
          data-testid={`media-status-${p.id}`}
          className={`text-[10px] ${p.hasKey ? 'text-emerald-400' : 'text-amber-500'}`}
        >
          {p.hasKey ? '● CONFIGURADO' : '○ SEM KEY'}
        </span>
        <label className="ml-auto flex items-center gap-1 text-[10px] text-zinc-400">
          <input
            type="checkbox"
            checked={p.enabled}
            onChange={(e) => onSetEnabled(p.id, e.target.checked)}
            aria-label={`habilitar-${p.id}`}
          />
          habilitado
        </label>
      </div>
      <div className="mt-1.5 flex items-center gap-1.5">
        <input
          aria-label={`key-${p.id}`}
          value={key}
          onChange={(e) => setKey(e.target.value)}
          type="password"
          placeholder="API key"
          className="w-40 rounded bg-zinc-800 px-1.5 py-0.5 text-[11px]"
        />
        <button
          type="button"
          disabled={!key.trim()}
          onClick={() => { onSetKey(p.id, key.trim()); setKey('') }}
          className="rounded bg-sky-700 px-1.5 py-0.5 text-[10px] text-white disabled:opacity-40"
        >
          salvar key
        </button>
        {p.hasKey && (
          <button type="button" onClick={() => onClearKey(p.id)} className="text-[10px] text-zinc-500 hover:text-red-400">
            limpar key
          </button>
        )}
      </div>
    </div>
  )
}

export function MediaPanel({ onClose, embedded }: { onClose: () => void; embedded?: boolean }) {
  const [providers, setProviders] = useState<MediaProviderView[]>([])
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    setProviders(await window.term.invoke('media:listProviders', undefined))
  }, [])

  useEffect(() => { void load() }, [load])

  async function setEnabled(id: MediaProviderId, enabled: boolean) {
    setProviders(await window.term.invoke('media:setEnabled', { id, enabled }))
  }
  async function setKey(id: MediaProviderId, key: string) {
    setError(null)
    try {
      setProviders(await window.term.invoke('media:setKey', { id, key }))
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }
  async function clearKey(id: MediaProviderId) {
    setProviders(await window.term.invoke('media:clearKey', { id }))
  }

  const panel = (
      <div
        className={embedded ? 'flex h-full w-full flex-col text-sm' : 'flex h-[70vh] w-[42rem] flex-col rounded border border-zinc-700 bg-zinc-900 text-sm'}
        onClick={embedded ? undefined : (e) => e.stopPropagation()}
        data-testid="media-panel"
      >
        <div className="flex items-center gap-2 border-b border-zinc-800 px-3 py-2">
          <span className="font-medium">Mídia</span>
          <span className="text-[10px] text-zinc-500">imagem · vídeo · voz via tools MCP</span>
          {!embedded && (
            <button type="button" onClick={onClose} className="ml-auto text-xs text-zinc-400 hover:text-zinc-200">
              fechar
            </button>
          )}
        </div>
        {error && <div className="px-3 py-1 text-[11px] text-red-400" data-testid="media-error">{error}</div>}
        <div className="min-h-0 flex-1 overflow-y-auto">
          {providers.map((p) => (
            <ProviderCard key={p.id} p={p} onSetEnabled={(id, e) => void setEnabled(id, e)} onSetKey={(id, k) => void setKey(id, k)} onClearKey={(id) => void clearKey(id)} />
          ))}
        </div>
      </div>
  )

  if (embedded) return panel
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50" onClick={onClose}>
      {panel}
    </div>
  )
}
