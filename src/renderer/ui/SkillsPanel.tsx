import { useCallback, useEffect, useState } from 'react'
import type { SkillInfo, SkillCli, CatalogSearchResult } from '@shared/ipc'
import { SKILL_ENFORCEMENT, type SkillEnforcement } from '@shared/skills'

const CLIS: SkillCli[] = ['claude', 'codex', 'gemini']
const CLI_LABEL: Record<SkillCli, string> = { claude: 'claude', codex: 'codex', gemini: 'gemini' }
// Critério de sucesso #6 (F5): o painel mostra o nível de enforcement por CLI — claude
// bloqueia a invocação de skills fora da allowlist (hook mecânico); codex/gemini só
// restringem o que é instalado, sem bloquear a invocação (deploy-only).
const ENFORCEMENT_LABEL: Record<SkillEnforcement, string> = {
  hook: 'mecânico (hook)',
  'deploy-only': 'deploy-only',
}
const enforcementFor = (cli: SkillCli): string => ENFORCEMENT_LABEL[SKILL_ENFORCEMENT[cli]]

function InstalledTab() {
  const [skills, setSkills] = useState<SkillInfo[]>([])
  const [selectedId, setSelectedId] = useState<string | null>(null)

  const load = useCallback(async () => {
    const list = await window.term.invoke('skills:scan', undefined)
    setSkills(list)
  }, [])

  useEffect(() => {
    void load()
    const off = window.term.onSkillsChanged(() => void load())
    return off
  }, [load])

  async function remove(id: string, cli: SkillCli) {
    const list = await window.term.invoke('skills:uninstall', { id, cli })
    setSkills(list)
  }

  const selected = skills.find((s) => s.id === selectedId) ?? null

  return (
    <div className="flex min-h-0 flex-1">
      <div className="min-h-0 w-1/2 overflow-y-auto border-r border-zinc-800" data-testid="skills-installed-list">
        {skills.length === 0 && (
          <div className="px-3 py-4 text-center text-xs text-zinc-600">nenhuma skill instalada</div>
        )}
        {skills.map((s) => (
          <button
            key={s.id}
            type="button"
            data-testid={`skill-${s.id}`}
            onClick={() => setSelectedId(s.id)}
            className={`flex w-full flex-col gap-0.5 border-b border-zinc-800/60 px-3 py-2 text-left ${selectedId === s.id ? 'bg-zinc-800/60' : ''}`}
          >
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="truncate text-xs font-medium text-zinc-100">{s.name}</span>
              {s.warnings?.length ? (
                <span className="text-amber-500" title={s.warnings.join(', ')}>⚠</span>
              ) : null}
            </div>
            <div className="flex flex-wrap gap-1">
              {s.presences.map((p) => (
                <span
                  key={`${p.cli}-${p.scope}-${p.path}`}
                  data-testid={`badge-${s.id}-${p.cli}`}
                  className="rounded bg-zinc-800 px-1 text-[10px] text-zinc-300"
                  title={p.path}
                >
                  {CLI_LABEL[p.cli]}·{p.scope}{p.managedByMaestro ? '·managed' : ''}
                </span>
              ))}
            </div>
          </button>
        ))}
      </div>
      <div className="min-h-0 w-1/2 overflow-y-auto p-3" data-testid="skill-detail">
        {!selected ? (
          <div className="text-xs text-zinc-600">selecione uma skill à esquerda</div>
        ) : (
          <div className="space-y-2">
            <div className="text-sm font-medium text-zinc-100">{selected.name}</div>
            {selected.version && <div className="text-[10px] text-zinc-500">v{selected.version}</div>}
            <div className="whitespace-pre-wrap text-xs text-zinc-400">{selected.description || '(sem descrição)'}</div>
            <div className="space-y-1">
              {selected.presences.map((p) => (
                <div key={`${p.cli}-${p.scope}-${p.path}`} className="flex items-center gap-2 text-[11px] text-zinc-400">
                  <span className="rounded bg-zinc-800 px-1 text-[10px] text-zinc-300">{CLI_LABEL[p.cli]}</span>
                  <span>{p.scope}</span>
                  <span
                    data-testid={`enforcement-${selected.id}-${p.cli}`}
                    className="shrink-0 text-[10px] text-zinc-500"
                    title="nível de enforcement mecânico deste CLI (F5 critério #6)"
                  >
                    {enforcementFor(p.cli)}
                  </span>
                  <span className="min-w-0 flex-1 truncate text-zinc-600" title={p.path}>{p.path}</span>
                  {p.scope === 'user' && p.managedByMaestro && (
                    <button
                      type="button"
                      data-testid={`remove-${selected.id}-${p.cli}`}
                      onClick={() => void remove(selected.id, p.cli)}
                      className="shrink-0 text-[10px] text-zinc-500 hover:text-red-400"
                    >
                      remover
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

function CatalogTab() {
  const [query, setQuery] = useState('')
  const [items, setItems] = useState<CatalogSearchResult[]>([])
  const [stale, setStale] = useState(false)
  const [targetCli, setTargetCli] = useState<SkillCli>('claude')
  const [installingId, setInstallingId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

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
    const t = setTimeout(() => void search(query), 300) // debounce 300ms
    return () => clearTimeout(t)
  }, [query, search])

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

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {stale && (
        <div data-testid="catalog-stale-banner" className="border-b border-amber-800/60 bg-amber-900/30 px-3 py-1.5 text-[11px] text-amber-300">
          offline — mostrando cache
        </div>
      )}
      <div className="flex items-center gap-2 border-b border-zinc-800 px-3 py-2">
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="buscar skills no catálogo…"
          data-testid="catalog-search-input"
          className="min-w-0 flex-1 rounded bg-zinc-800 px-2 py-1 text-xs text-zinc-200"
        />
        <select
          aria-label="CLI alvo"
          data-testid="catalog-target-cli"
          value={targetCli}
          onChange={(e) => setTargetCli(e.target.value as SkillCli)}
          className="rounded bg-zinc-800 px-1 py-1 text-xs text-zinc-200"
        >
          {CLIS.map((c) => (
            <option key={c} value={c}>{CLI_LABEL[c]}</option>
          ))}
        </select>
        <span data-testid="catalog-target-enforcement" className="shrink-0 text-[10px] text-zinc-500">
          enforcement: {enforcementFor(targetCli)}
        </span>
      </div>
      {error && <div className="px-3 py-1 text-[11px] text-red-400">{error}</div>}
      <div className="min-h-0 flex-1 overflow-y-auto" data-testid="catalog-results">
        {items.length === 0 && (
          <div className="px-3 py-4 text-center text-xs text-zinc-600">nenhum resultado</div>
        )}
        {items.map((it) => {
          const installed = it.installed.includes(targetCli)
          return (
            <div
              key={it.id}
              data-testid={`catalog-item-${it.id}`}
              className="flex items-center gap-2 border-b border-zinc-800/60 px-3 py-2"
            >
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="truncate text-xs font-medium text-zinc-100">{it.name}</span>
                  {installed && (
                    <span data-testid={`installed-${it.id}`} className="rounded bg-emerald-900/60 px-1 text-[10px] text-emerald-300">
                      instalada
                    </span>
                  )}
                </div>
                <div className="truncate text-[11px] text-zinc-500">{it.description}</div>
              </div>
              <button
                type="button"
                data-testid={`install-${it.id}`}
                disabled={installingId === it.id}
                onClick={() => void install(it.id)}
                className="shrink-0 rounded bg-sky-700 px-2 py-0.5 text-[11px] text-white disabled:opacity-50"
              >
                {installingId === it.id ? 'instalando…' : installed ? 'reinstalar' : 'instalar'}
              </button>
            </div>
          )
        })}
      </div>
    </div>
  )
}

export function SkillsPanel({ onClose }: { onClose: () => void }) {
  const [tab, setTab] = useState<'installed' | 'catalog'>('installed')

  return (
    <div className="absolute inset-0 z-50 flex items-center justify-center bg-black/50" onClick={onClose}>
      <div
        className="flex h-[70vh] w-[40rem] flex-col rounded border border-zinc-700 bg-zinc-900 text-sm"
        onClick={(e) => e.stopPropagation()}
        data-testid="skills-panel"
      >
        <div className="flex items-center gap-2 border-b border-zinc-800 px-3 py-2">
          <span className="font-medium">Skills</span>
          <button type="button" onClick={onClose} className="ml-auto text-xs text-zinc-400 hover:text-zinc-200">
            fechar
          </button>
        </div>
        <div className="flex border-b border-zinc-800">
          <button
            type="button"
            data-testid="tab-installed"
            onClick={() => setTab('installed')}
            className={`px-3 py-1.5 text-xs ${tab === 'installed' ? 'border-b-2 border-sky-500 text-zinc-100' : 'text-zinc-500'}`}
          >
            Instaladas
          </button>
          <button
            type="button"
            data-testid="tab-catalog"
            onClick={() => setTab('catalog')}
            className={`px-3 py-1.5 text-xs ${tab === 'catalog' ? 'border-b-2 border-sky-500 text-zinc-100' : 'text-zinc-500'}`}
          >
            Catálogo
          </button>
        </div>
        {tab === 'installed' ? <InstalledTab /> : <CatalogTab />}
      </div>
    </div>
  )
}
