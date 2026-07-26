// Marketplace unificado (core da fase anterior): descoberta + instalação 1-clique de
// skills/agents/hooks via catalog:search + catalog:install (já roteiam por
// CatalogItem.type — ver installByType.ts). Este painel MOVEU a descoberta que antes
// vivia na aba Catálogo do SkillsPanel; o SkillsPanel agora só lista o que já está
// instalado (evita duplicar o fluxo de install em dois lugares).

import { useCallback, useEffect, useMemo, useState } from 'react'
import type { SkillCli, CatalogSearchResult, CatalogItemType, RegistrySourceConfig } from '@shared/ipc'
import { catalogItemType } from '@shared/ipc'

const CLIS: SkillCli[] = ['claude', 'codex', 'gemini']
const CLI_LABEL: Record<SkillCli, string> = { claude: 'claude', codex: 'codex', gemini: 'gemini' }

type TypeFilter = 'all' | CatalogItemType
type Tab = 'buscar' | 'fontes'

const TYPE_FILTERS: { value: TypeFilter; label: string }[] = [
  { value: 'all', label: 'TODOS' },
  { value: 'agent', label: 'AGENTS' },
  { value: 'skill', label: 'SKILLS' },
  { value: 'hook', label: 'HOOKS' },
  { value: 'mcp', label: 'MCP' },
  { value: 'recipe', label: 'RECEITAS' },
]

// badge colorido por tipo (molde dos badges de role do AgentCatalog). 'mcp' (F8, MCP
// install): agora tem instalador (ver installByType.ts) — instalar exige confirmação extra
// (ver mcpConfirmId abaixo), já que registra um processo/endpoint externo.
// 'recipe' (F8, Harness automático §7.1): instala no Maestro, não num CLI — ver badge
// "instala no Maestro" abaixo, no lugar do seletor de CLI alvo.
const TYPE_LABEL: Record<CatalogItemType, string> = { skill: 'skill', agent: 'agent', hook: 'hook', mcp: 'mcp', recipe: 'receita' }
const TYPE_BADGE_CLASS: Record<CatalogItemType, string> = {
  skill: 'bg-sky-900/60 text-sky-300',
  agent: 'bg-violet-900/60 text-violet-300',
  hook: 'bg-amber-900/60 text-amber-300',
  mcp: 'bg-rose-900/60 text-rose-300',
  recipe: 'bg-emerald-900/60 text-emerald-300',
}

function TypeBadge({ type }: { type: CatalogItemType }) {
  return (
    <span data-testid={`type-badge-${type}`} className={`shrink-0 rounded px-1 text-[10px] ${TYPE_BADGE_CLASS[type]}`}>
      {TYPE_LABEL[type]}
    </span>
  )
}

export function MarketplacePanel({ onClose, embedded }: { onClose: () => void; embedded?: boolean }) {
  const [query, setQuery] = useState('')
  const [typeFilter, setTypeFilter] = useState<TypeFilter>('all')
  const [items, setItems] = useState<CatalogSearchResult[]>([])
  const [stale, setStale] = useState(false)
  const [targetCli, setTargetCli] = useState<SkillCli>('claude')
  const [installingId, setInstallingId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [refreshing, setRefreshing] = useState(false)
  // F8 (MCP install) — instalar um item type=mcp registra um processo (stdio) ou endpoint
  // (http) que o CLI passa a executar/chamar a cada sessão. 1º clique em "instalar" arma o
  // aviso em vez de instalar direto; só o 2º clique ("instalar mesmo assim") dispara
  // catalog:install. Troca de item/busca desarma (evita confirmar por engano o item errado).
  const [mcpConfirmId, setMcpConfirmId] = useState<string | null>(null)
  // F8 (App schema+multi) — aba Fontes (multi-registry). Estado isolado do resto do painel;
  // só carrega quando o usuário troca pra essa aba (evita round-trip extra na abertura padrão).
  const [tab, setTab] = useState<Tab>('buscar')
  const [registries, setRegistries] = useState<RegistrySourceConfig[]>([])
  const [registriesError, setRegistriesError] = useState<string | null>(null)
  const [newRegName, setNewRegName] = useState('')
  const [newRegUrl, setNewRegUrl] = useState('')
  const [addingRegistry, setAddingRegistry] = useState(false)

  const loadRegistries = useCallback(async () => {
    try {
      setRegistries(await window.term.invoke('registries:list', undefined))
    } catch (e) {
      setRegistriesError(e instanceof Error ? e.message : String(e))
    }
  }, [])

  useEffect(() => {
    if (tab === 'fontes') void loadRegistries()
  }, [tab, loadRegistries])

  async function addRegistry() {
    setAddingRegistry(true)
    setRegistriesError(null)
    try {
      const r = await window.term.invoke('registries:add', { name: newRegName, url: newRegUrl })
      if (!r.ok) {
        setRegistriesError(r.message ?? 'falha ao adicionar fonte')
      } else {
        setRegistries(r.registries)
        setNewRegName('')
        setNewRegUrl('')
      }
    } finally {
      setAddingRegistry(false)
    }
  }

  async function removeRegistry(id: string) {
    setRegistriesError(null)
    try {
      setRegistries(await window.term.invoke('registries:remove', { id }))
    } catch (e) {
      setRegistriesError(e instanceof Error ? e.message : String(e))
    }
  }

  async function toggleRegistry(id: string, enabled: boolean) {
    setRegistriesError(null)
    try {
      setRegistries(await window.term.invoke('registries:toggle', { id, enabled }))
    } catch (e) {
      setRegistriesError(e instanceof Error ? e.message : String(e))
    }
  }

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

  // troca de busca/filtro desarma o aviso de MCP pendente (evita confirmar por engano um
  // item que saiu da lista visível).
  useEffect(() => { setMcpConfirmId(null) }, [query, typeFilter])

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

  const panel = (
      <div
        className={embedded ? 'flex h-full w-full flex-col text-sm' : 'flex h-[75vh] w-[56rem] flex-col rounded border border-zinc-700 bg-zinc-900 text-sm'}
        onClick={embedded ? undefined : (e) => e.stopPropagation()}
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
          {!embedded && (
            <button type="button" onClick={onClose} className="text-xs text-zinc-400 hover:text-zinc-200">
              fechar
            </button>
          )}
        </div>
        <div className="flex border-b border-zinc-800">
          <button
            type="button"
            data-testid="marketplace-tab-buscar"
            onClick={() => setTab('buscar')}
            className={`px-3 py-1.5 text-xs ${tab === 'buscar' ? 'border-b-2 border-sky-500 text-zinc-100' : 'text-zinc-500'}`}
          >
            buscar
          </button>
          <button
            type="button"
            data-testid="marketplace-tab-fontes"
            onClick={() => setTab('fontes')}
            className={`px-3 py-1.5 text-xs ${tab === 'fontes' ? 'border-b-2 border-sky-500 text-zinc-100' : 'text-zinc-500'}`}
          >
            fontes
          </button>
        </div>
        {tab === 'fontes' ? (
          <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-3" data-testid="registries-tab">
            <div className="text-[11px] text-zinc-500">
              Fontes do catálogo — a ordem define precedência (em colisão de id, a primeira que declarar vence). O botão
              &quot;atualizar&quot; da aba buscar força re-busca em todas as fontes habilitadas.
            </div>
            {registriesError && (
              <div className="text-[11px] text-red-400" data-testid="registries-error">{registriesError}</div>
            )}
            <div className="space-y-1" data-testid="registries-list">
              {registries.map((r) => (
                <div
                  key={r.id}
                  data-testid={`registry-${r.id}`}
                  className="flex items-center gap-2 rounded border border-zinc-800 px-2 py-1.5"
                >
                  <input
                    type="checkbox"
                    aria-label={`habilitar fonte ${r.name}`}
                    data-testid={`registry-toggle-${r.id}`}
                    checked={r.enabled}
                    onChange={(e) => void toggleRegistry(r.id, e.target.checked)}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-xs text-zinc-100">
                      {r.name}{' '}
                      {r.id === 'default' && <span className="text-[10px] text-emerald-400">(oficial)</span>}
                    </div>
                    <div className="truncate text-[10px] text-zinc-500" title={r.url}>{r.url}</div>
                  </div>
                  <button
                    type="button"
                    data-testid={`registry-remove-${r.id}`}
                    onClick={() => void removeRegistry(r.id)}
                    className="shrink-0 text-[11px] text-red-400 hover:text-red-300"
                  >
                    remover
                  </button>
                </div>
              ))}
            </div>
            <div className="space-y-1.5 border-t border-zinc-800 pt-3">
              <div className="text-[10px] uppercase tracking-wide text-zinc-600">adicionar fonte</div>
              <input
                value={newRegName}
                onChange={(e) => setNewRegName(e.target.value)}
                placeholder="nome (ex.: meu fork)"
                data-testid="registry-new-name"
                className="w-full rounded bg-zinc-800 px-2 py-1 text-xs text-zinc-200"
              />
              <input
                value={newRegUrl}
                onChange={(e) => setNewRegUrl(e.target.value)}
                placeholder="https://.../maestro-registry (ou file:///C:/caminho — teste local)"
                data-testid="registry-new-url"
                className="w-full rounded bg-zinc-800 px-2 py-1 text-xs text-zinc-200"
              />
              <div className="text-[10px] text-amber-400" data-testid="registries-trusted-warning">
                Fontes de terceiros não passam pelo gate de licença/curadoria do Maestro — hooks e agentes vindos dela
                podem executar comandos locais ou conectar serviços externos. Revise a origem antes de instalar itens dela.
              </div>
              <button
                type="button"
                data-testid="registry-add-submit"
                disabled={addingRegistry || !newRegName.trim() || !newRegUrl.trim()}
                onClick={() => void addRegistry()}
                className="rounded bg-sky-700 px-2 py-1 text-[11px] text-white disabled:opacity-50"
              >
                {addingRegistry ? 'adicionando…' : 'adicionar'}
              </button>
            </div>
          </div>
        ) : (
          <>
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
              const mcpArmed = type === 'mcp' && mcpConfirmId === it.id
              return (
                <div
                  key={it.id}
                  data-testid={`marketplace-item-${it.id}`}
                  onClick={() => setSelectedId(it.id)}
                  className={`border-b border-zinc-800/60 px-3 py-2 ${selectedId === it.id ? 'bg-zinc-800/60' : ''}`}
                >
                  <div className="flex cursor-pointer items-start gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="truncate text-xs font-medium text-zinc-100">{it.name}</span>
                      <TypeBadge type={type} />
                      {type === 'recipe' && (
                        <span data-testid={`recipe-target-${it.id}`} className="rounded bg-zinc-800 px-1 text-[10px] text-zinc-400">
                          instala no Maestro
                        </span>
                      )}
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
                    {/* F8 — atribuição/licença (author/license/source), quando presentes no item. */}
                    {(it.license || it.author || it.source) && (
                      <div className="flex flex-wrap gap-1 pt-0.5">
                        {it.license && (
                          <span data-testid={`license-${it.id}`} className="rounded bg-zinc-800 px-1 text-[10px] text-emerald-400">
                            {it.license}
                          </span>
                        )}
                        {it.author && (
                          <span data-testid={`author-${it.id}`} className="rounded bg-zinc-800 px-1 text-[10px] text-zinc-400">
                            by {it.author}
                          </span>
                        )}
                        {it.source && (
                          <span data-testid={`source-${it.id}`} className="truncate rounded bg-zinc-800 px-1 text-[10px] text-zinc-400" title={it.source}>
                            fonte: {it.source}
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                  <button
                    type="button"
                    data-testid={`install-${it.id}`}
                    disabled={installingId === it.id}
                    onClick={(e) => {
                      e.stopPropagation()
                      // F8 (MCP install) — 1º clique num item type=mcp só arma o aviso de
                      // segurança; o 2º clique (label "confirmar instalação") dispara o install.
                      if (type === 'mcp' && !mcpArmed) { setMcpConfirmId(it.id); return }
                      setMcpConfirmId(null)
                      void install(it.id)
                    }}
                    className="shrink-0 rounded bg-sky-700 px-2 py-0.5 text-[11px] text-white disabled:opacity-50"
                  >
                    {installingId === it.id ? 'instalando…' : mcpArmed ? 'confirmar instalação' : installed ? 'reinstalar' : 'instalar'}
                  </button>
                </div>
                {mcpArmed && (
                  <div
                    data-testid={`mcp-install-warning-${it.id}`}
                    className="mt-1.5 rounded border border-rose-900/50 bg-rose-950/30 px-2 py-1 text-[11px] text-rose-300"
                  >
                    Instalar este servidor MCP registra um processo ou endpoint externo que o CLI passa a executar/chamar
                    a cada sessão — confirme só se você confia na origem deste item.
                  </div>
                )}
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
                {(selected.license || selected.author || selected.source) && (
                  <div className="space-y-0.5 text-[11px] text-zinc-500" data-testid="marketplace-detail-attribution">
                    {selected.license && <div>licença: <span className="text-emerald-400">{selected.license}</span></div>}
                    {selected.author && <div>autor: {selected.author}</div>}
                    {selected.source && <div className="truncate" title={selected.source}>fonte: {selected.source}</div>}
                  </div>
                )}
                <div className="whitespace-pre-wrap text-xs text-zinc-400">{selected.description || '(sem descrição)'}</div>
                {catalogItemType(selected) === 'recipe' ? (
                  <div className="text-[11px] text-zinc-500" data-testid="marketplace-detail-recipe-note">
                    Receita — instala direto no Maestro (RecipesStore), não em um CLI específico. Depois de instalada,
                    aparece no cardápio de Receitas para iniciar uma missão.
                  </div>
                ) : (
                  <div>
                    <div className="pb-0.5 text-[10px] uppercase tracking-wide text-zinc-600">CLIs compatíveis</div>
                    <div className="flex flex-wrap gap-1">
                      {selected.clis.map((c) => (
                        <span key={c} className="rounded bg-zinc-800 px-1 text-[10px] text-zinc-300">{CLI_LABEL[c]}</span>
                      ))}
                    </div>
                  </div>
                )}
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
          </>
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
