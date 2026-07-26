// F9 — Providers (molde do Overclock: CLIs detectados no PATH + providers remotos/API).
// Grade de CLIs (ativo/ausente + contagem de modelos) + seção "remotos" com CRUD de
// metadados e key (a key nunca volta do main — só o flag hasKey).

import { useCallback, useEffect, useState } from 'react'
import type { CliDetection, CliId, RemoteProviderView } from '@shared/ipc'

const CLI_LABEL: Record<CliId, string> = {
  claude: 'claude',
  codex: 'codex',
  gemini: 'gemini',
  antigravity: 'antigravity',
  opencode: 'opencode',
  amp: 'amp',
}

function CliGrid({ clis }: { clis: CliDetection[] }) {
  return (
    <div className="grid grid-cols-3 gap-2 p-3" data-testid="providers-cli-grid">
      {clis.map((c) => (
        <div
          key={c.cli}
          data-testid={`cli-card-${c.cli}`}
          className={`rounded border px-2 py-1.5 text-xs ${c.present ? 'border-emerald-800 bg-emerald-950/30' : 'border-zinc-800 bg-zinc-900/40'}`}
        >
          <div className="flex items-center justify-between">
            <span className="font-medium text-zinc-100">{CLI_LABEL[c.cli]}</span>
            <span
              data-testid={`cli-status-${c.cli}`}
              className={c.present ? 'text-emerald-400' : 'text-zinc-600'}
            >
              {c.present ? '● ativo' : '○ ausente'}
            </span>
          </div>
          <div className="mt-0.5 text-[10px] text-zinc-500">
            {c.present ? `${c.models?.length ?? 0} modelo(s)` : 'não encontrado no PATH'}
          </div>
        </div>
      ))}
    </div>
  )
}

interface NewRemoteForm { name: string; baseUrl: string; models: string; key: string }
const emptyRemoteForm = (): NewRemoteForm => ({ name: '', baseUrl: '', models: '', key: '' })

function RemoteRow({
  p, testMsg, onRemove, onSetKey, onClearKey, onTest,
}: {
  p: RemoteProviderView
  testMsg?: string
  onRemove: (id: string) => void
  onSetKey: (id: string, key: string) => void
  onClearKey: (id: string) => void
  onTest: (id: string) => void
}) {
  const [key, setKey] = useState('')

  return (
    <div className="border-b border-zinc-800/60 px-3 py-2" data-testid={`remote-${p.id}`}>
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-xs font-medium text-zinc-100">{p.name}</span>
        <span className="truncate text-[10px] text-zinc-500">{p.baseUrl}</span>
        <span className="rounded bg-zinc-800 px-1 text-[10px] text-zinc-300">{p.models.length} modelo(s)</span>
        <span
          data-testid={`remote-haskey-${p.id}`}
          className={`text-[10px] ${p.hasKey ? 'text-emerald-400' : 'text-amber-500'}`}
        >
          {p.hasKey ? '● key configurada' : '○ sem key'}
        </span>
        <div className="ml-auto flex gap-2">
          <button type="button" onClick={() => onTest(p.id)} className="text-[10px] text-sky-400 hover:text-sky-300">
            testar
          </button>
          <button type="button" onClick={() => onRemove(p.id)} className="text-[10px] text-zinc-500 hover:text-red-400">
            remover
          </button>
        </div>
      </div>
      {testMsg && <div className="mt-1 text-[10px] text-zinc-400" data-testid={`remote-test-${p.id}`}>{testMsg}</div>}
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

export function ProvidersPanel({ onClose, embedded }: { onClose: () => void; embedded?: boolean }) {
  const [clis, setClis] = useState<CliDetection[]>([])
  const [remotes, setRemotes] = useState<RemoteProviderView[]>([])
  const [showForm, setShowForm] = useState(false)
  const [form, setForm] = useState<NewRemoteForm>(emptyRemoteForm)
  const [error, setError] = useState<string | null>(null)
  const [testResults, setTestResults] = useState<Record<string, string>>({})

  const loadClis = useCallback(async () => {
    setClis(await window.term.invoke('providers:detectClis', undefined))
  }, [])
  const loadRemotes = useCallback(async () => {
    setRemotes(await window.term.invoke('providers:listRemote', undefined))
  }, [])

  useEffect(() => { void loadClis(); void loadRemotes() }, [loadClis, loadRemotes])

  async function addRemote() {
    setError(null)
    const models = form.models.split(',').map((m) => m.trim()).filter(Boolean)
    if (!form.name.trim() || !form.baseUrl.trim() || models.length === 0) {
      setError('nome, baseUrl e ao menos 1 model são obrigatórios')
      return
    }
    try {
      const list = await window.term.invoke('providers:addRemote', {
        name: form.name.trim(), baseUrl: form.baseUrl.trim(), models,
      })
      let next = list
      const created = list.find((p) => !remotes.some((r) => r.id === p.id))
      if (created && form.key.trim()) {
        next = await window.term.invoke('providers:setKey', { id: created.id, key: form.key.trim() })
      }
      setRemotes(next)
      setForm(emptyRemoteForm())
      setShowForm(false)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }

  async function removeRemote(id: string) {
    setRemotes(await window.term.invoke('providers:removeRemote', { id }))
    setTestResults((prev) => { const { [id]: _drop, ...rest } = prev; return rest })
  }
  async function setKey(id: string, key: string) {
    setError(null)
    try {
      setRemotes(await window.term.invoke('providers:setKey', { id, key }))
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }
  async function clearKey(id: string) {
    setRemotes(await window.term.invoke('providers:clearKey', { id }))
  }
  async function testRemote(id: string) {
    const r = await window.term.invoke('providers:testRemote', { id })
    setTestResults((prev) => ({ ...prev, [id]: r.message ?? (r.ok ? 'ok' : 'falhou') }))
  }

  const panel = (
      <div
        className={embedded ? 'flex h-full w-full flex-col text-sm' : 'flex h-[75vh] w-[42rem] flex-col rounded border border-zinc-700 bg-zinc-900 text-sm'}
        onClick={embedded ? undefined : (e) => e.stopPropagation()}
        data-testid="providers-panel"
      >
        <div className="flex items-center gap-2 border-b border-zinc-800 px-3 py-2">
          <span className="font-medium">Providers</span>
          {!embedded && (
            <button type="button" onClick={onClose} className="ml-auto text-xs text-zinc-400 hover:text-zinc-200">
              fechar
            </button>
          )}
        </div>

        {error && !showForm && <div className="px-3 py-1 text-[11px] text-red-400" data-testid="providers-error">{error}</div>}
        <div className="min-h-0 flex-1 overflow-y-auto">
          <div className="border-b border-zinc-800 px-3 pt-2 text-[11px] font-medium uppercase tracking-wide text-zinc-500">
            CLIs (PATH)
          </div>
          <CliGrid clis={clis} />

          <div className="flex items-center gap-2 border-b border-t border-zinc-800 px-3 py-2 text-[11px] font-medium uppercase tracking-wide text-zinc-500">
            <span>Remotos ({remotes.length})</span>
            <button
              type="button"
              onClick={() => setShowForm((v) => !v)}
              className="ml-auto rounded bg-sky-700 px-1.5 py-0.5 text-[10px] normal-case tracking-normal text-white"
            >
              + adicionar
            </button>
          </div>

          {showForm && (
            <div className="space-y-2 border-b border-zinc-800 px-3 py-2" data-testid="remote-form">
              <div className="grid grid-cols-2 gap-2">
                <input
                  aria-label="remote-name"
                  value={form.name}
                  onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                  placeholder="nome (ex.: OpenRouter)"
                  className="rounded bg-zinc-800 px-1.5 py-0.5 text-xs"
                />
                <input
                  aria-label="remote-baseUrl"
                  value={form.baseUrl}
                  onChange={(e) => setForm((f) => ({ ...f, baseUrl: e.target.value }))}
                  placeholder="baseUrl (https://...)"
                  className="rounded bg-zinc-800 px-1.5 py-0.5 text-xs"
                />
                <input
                  aria-label="remote-models"
                  value={form.models}
                  onChange={(e) => setForm((f) => ({ ...f, models: e.target.value }))}
                  placeholder="models (vírgula)"
                  className="col-span-2 rounded bg-zinc-800 px-1.5 py-0.5 text-xs"
                />
                <input
                  aria-label="remote-key"
                  value={form.key}
                  onChange={(e) => setForm((f) => ({ ...f, key: e.target.value }))}
                  type="password"
                  placeholder="API key (opcional agora)"
                  className="col-span-2 rounded bg-zinc-800 px-1.5 py-0.5 text-xs"
                />
              </div>
              {error && <div className="text-[11px] text-red-400">{error}</div>}
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => { setShowForm(false); setForm(emptyRemoteForm()); setError(null) }} className="rounded bg-zinc-800 px-2 py-0.5 text-xs text-zinc-300">
                  cancelar
                </button>
                <button type="button" onClick={() => void addRemote()} className="rounded bg-sky-600 px-2 py-0.5 text-xs text-white">
                  salvar
                </button>
              </div>
            </div>
          )}

          {remotes.length === 0 && !showForm && (
            <div className="px-3 py-4 text-center text-xs text-zinc-600">nenhum provider remoto</div>
          )}
          {remotes.map((p) => (
            <RemoteRow
              key={p.id}
              p={p}
              testMsg={testResults[p.id]}
              onRemove={(id) => void removeRemote(id)}
              onSetKey={(id, key) => void setKey(id, key)}
              onClearKey={(id) => void clearKey(id)}
              onTest={(id) => void testRemote(id)}
            />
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
