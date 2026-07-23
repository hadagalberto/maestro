// Marketplace unificado (core da fase anterior): descoberta + instalação 1-clique de
// skills/agents/hooks via catalog:search + catalog:install (já roteiam por
// CatalogItem.type — ver installByType.ts). Este painel MOVEU a descoberta que antes
// vivia na aba Catálogo do SkillsPanel; o SkillsPanel agora só lista o que já está
// instalado (evita duplicar o fluxo de install em dois lugares).

import { useCallback, useEffect, useMemo, useState } from 'react'
import type { SkillCli, CatalogSearchResult, CatalogItemType } from '@shared/ipc'
import { catalogItemType } from '@shared/ipc'

const CLIS: SkillCli[] = ['claude', 'codex', 'gemini']
const CLI_LABEL: Record<SkillCli, string> = { claude: 'claude', codex: 'codex', gemini: 'gemini' }

type TypeFilter = 'all' | CatalogItemType

const TYPE_FILTERS: { value: TypeFilter; label: string }[] = [
  { value: 'all', label: 'TODOS' },
  { value: 'agent', label: 'AGENTS' },
  { value: 'skill', label: 'SKILLS' },
  { value: 'hook', label: 'HOOKS' },
]

// badge colorido por tipo (molde dos badges de role do AgentCatalog).
const TYPE_LABEL: Record<CatalogItemType, string> = { skill: 'skill', agent: 'agent', hook: 'hook' }
const TYPE_BADGE_CLASS: Record<CatalogItemType, string> = {
  skill: 'bg-sky-900/60 text-sky-300',
  agent: 'bg-violet-900/60 text-violet-300',
  hook: 'bg-amber-900/60 text-amber-300',
}

function TypeBadge({ type }: { type: CatalogItemType }) {
  return (
    <span data-testid={`type-badge-${type}`} className={`shrink-0 rounded px-1 text-[10px] ${TYPE_BADGE_CLASS[type]}`}>
      {TYPE_LABEL[type]}
    </span>
  )
}

export function MarketplacePanel({ onClose }: { onClose: () => void }) {
  const [query, setQuery] = useState('')
  const [typeFilter, setTypeFilter] = useState<TypeFilter>('all')
  const [items, setItems] = useState<CatalogSearchResult[]>([])
  const [stale, setStale] = useState(false)
  const [targetCli, setTargetCli] = useState<SkillCli>('claude')
  const [installingId, setInstallingId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [refreshing, setRefreshing] = useState(false)

  const search = useCallback(async (q: string) => {
    try {
      const r = await window.term.invoke('catalog:search', { query: q })
      setItems(r.items)
      setStale(r.stale)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }, [])

  useEffect(() => {
    const t = setTimeout(() => void search(query), 300) // debounce 300ms (mesmo molde da aba Catálogo antiga)
    return () => clearTimeout(t)
  }, [query, search])

  const filtered = useMemo(
    () => items.filter((it) => typeFilter === 'all' || catalogItemType(it) === typeFilter),
    [items, typeFilter],
  )

  // Dúvida 1 do parecer da fase Painel: força catalog:index ignorar TTL (catalog:refresh já
  // existe ponta a ponta desde a fase anterior, só faltava o consumidor na UI) e re-hidrata
  // items+stale via search() — é o único jeito do usuário forçar re-busca sem esperar o TTL de 15min.
  async function refresh() {
    setRefreshing(true)
    setError(null)
    try {
      await window.term.invoke('catalog:refresh', undefined)
      await search(query)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setRefreshing(false)
    }
  }

  async function install(id: string) {
    setInstallingId(id)
    setError(null)
    try {
      const r = await window.term.invoke('catalog:install', { id, cli: targetCli })
      if (!r.ok) setError(r.message ?? 'falha ao instalar')
      await search(query)
    } finally {
      setInstallingId(null)
    }
  }

  const selected = filtered.find((it) => it.id === selectedId) ?? null

  return (
    <div className="absolute inset-0 z-50 flex items-center justify-center bg-black/50" onClick={onClose}>
      <div
        className="flex h-[75vh] w-[56rem] flex-col rounded border border-zinc-700 bg-zinc-900 text-sm"
        onClick={(e) => e.stopPropagation()}
        data-testid="marketplace-panel"
      >
        <div className="flex items-center gap-2 border-b border-zinc-800 px-3 py-2">
          <span className="font-medium" data-testid="marketplace-title">
            Marketplace — {filtered.length} componente{filtered.length === 1 ? '' : 's'}
          </span>
          <button
            type="button"
            data-testid="marketplace-refresh"
            disabled={refreshing}
            onClick={() => void refresh()}
            className="ml-auto text-xs text-zinc-400 hover:text-zinc-200 disabled:opacity-50"
          >
            {refreshing ? 'atualizando…' : 'atualizar'}
          </button>
          <button type="button" onClick={onClose} className="text-xs text-zinc-400 hover:text-zinc-200">
            fechar
          </button>
        </div>
        {stale && (
          <div data-testid="marketplace-stale-banner" className="border-b border-amber-800/60 bg-amber-900/30 px-3 py-1.5 text-[11px] text-amber-300">
            offline — mostrando cache{' '}
            <button
              type="button"
              data-testid="marketplace-stale-retry"
              disabled={refreshing}
              onClick={() => void refresh()}
              className="underline hover:text-amber-200 disabled:opacity-50"
            >
              tentar de novo
            </button>
          </div>
        )}
        <div className="flex border-b border-zinc-800">
          {TYPE_FILTERS.map((f) => (
            <button
              key={f.value}
              type="button"
              data-testid={`marketplace-filter-${f.value}`}
              onClick={() => setTypeFilter(f.value)}
              className={`px-3 py-1.5 text-xs ${typeFilter === f.value ? 'border-b-2 border-sky-500 text-zinc-100' : 'text-zinc-500'}`}
            >
              {f.label}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2 border-b border-zinc-800 px-3 py-2">
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="buscar no marketplace…"
            data-testid="marketplace-search-input"
            className="min-w-0 flex-1 rounded bg-zinc-800 px-2 py-1 text-xs text-zinc-200"
          />
          <select
            aria-label="CLI alvo"
            data-testid="marketplace-target-cli"
            value={targetCli}
            onChange={(e) => setTargetCli(e.target.value as SkillCli)}
            className="rounded bg-zinc-800 px-1 py-1 text-xs text-zinc-200"
          >
            {CLIS.map((c) => (
              <option key={c} value={c}>{CLI_LABEL[c]}</option>
            ))}
          </select>
        </div>
        {error && <div className="px-3 py-1 text-[11px] text-red-400" data-testid="marketplace-error">{error}</div>}
        <div className="flex min-h-0 flex-1">
          <div className="min-h-0 w-3/5 overflow-y-auto border-r border-zinc-800" data-testid="marketplace-results">
            {filtered.length === 0 && (
              <div className="px-3 py-4 text-center text-xs text-zinc-600">nenhum resultado</div>
            )}
            {filtered.map((it) => {
              const type = catalogItemType(it)
              const installed = it.installed.includes(targetCli)
              return (
                <div
                  key={it.id}
                  data-testid={`marketplace-item-${it.id}`}
                  onClick={() => setSelectedId(it.id)}
                  className={`flex cursor-pointer items-start gap-2 border-b border-zinc-800/60 px-3 py-2 ${selectedId === it.id ? 'bg-zinc-800/60' : ''}`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="truncate text-xs font-medium text-zinc-100">{it.name}</span>
                      <TypeBadge type={type} />
                      {installed && (
                        <span data-testid={`installed-${it.id}`} className="rounded bg-emerald-900/60 px-1 text-[10px] text-emerald-300">
                          instalado
                        </span>
                      )}
                    </div>
                    <div className="truncate text-[11px] text-zinc-500">{it.description}</div>
                    {it.tags.length > 0 && (
                      <div className="flex flex-wrap gap-1 pt-0.5">
                        {it.tags.map((t) => (
                          <span key={t} className="rounded bg-zinc-800 px-1 text-[10px] text-zinc-400">{t}</span>
                        ))}
                      </div>
                    )}
                  </div>
                  <button
                    type="button"
                    data-testid={`install-${it.id}`}
                    disabled={installingId === it.id}
                    onClick={(e) => { e.stopPropagation(); void install(it.id) }}
                    className="shrink-0 rounded bg-sky-700 px-2 py-0.5 text-[11px] text-white disabled:opacity-50"
                  >
                    {installingId === it.id ? 'instalando…' : installed ? 'reinstalar' : 'instalar'}
                  </button>
                </div>
              )
            })}
          </div>
          <div className="min-h-0 w-2/5 overflow-y-auto p-3" data-testid="marketplace-detail">
            {!selected ? (
              <div className="text-xs text-zinc-600">selecione um item à esquerda para ver os detalhes</div>
            ) : (
              <div className="space-y-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-sm font-medium text-zinc-100">{selected.name}</span>
                  <TypeBadge type={catalogItemType(selected)} />
                </div>
                <div className="text-[10px] text-zinc-500">v{selected.version}</div>
                <div className="whitespace-pre-wrap text-xs text-zinc-400">{selected.description || '(sem descrição)'}</div>
                <div>
                  <div className="pb-0.5 text-[10px] uppercase tracking-wide text-zinc-600">CLIs compatíveis</div>
                  <div className="flex flex-wrap gap-1">
                    {selected.clis.map((c) => (
                      <span key={c} className="rounded bg-zinc-800 px-1 text-[10px] text-zinc-300">{CLI_LABEL[c]}</span>
                    ))}
                  </div>
                </div>
                <div>
                  <div className="pb-0.5 text-[10px] uppercase tracking-wide text-zinc-600">arquivos</div>
                  <div className="space-y-0.5">
                    {selected.files.map((f) => (
                      <div key={f} className="truncate text-[11px] text-zinc-500" title={`${selected.dir}/${f}`}>{selected.dir}/{f}</div>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
