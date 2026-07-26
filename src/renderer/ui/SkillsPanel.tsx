// F5 §4.3 — skills instaladas. A descoberta+instalação (busca no catálogo/marketplace)
// mudou para o MarketplacePanel (core marketplace unificado) — este painel foca só na
// gestão do que já está instalado (ver MarketplacePanel.tsx para o fluxo de descoberta).

import { useCallback, useEffect, useState } from 'react'
import type { SkillInfo, SkillCli, CatalogSearchResult, CatalogItemType } from '@shared/ipc'
import { catalogItemType } from '@shared/ipc'
import { SKILL_ENFORCEMENT, type SkillEnforcement } from '@shared/skills'

const CLI_LABEL: Record<SkillCli, string> = { claude: 'claude', codex: 'codex', gemini: 'gemini' }
// Critério de sucesso #6 (F5): o painel mostra o nível de enforcement por CLI — claude
// bloqueia a invocação de skills fora da allowlist (hook mecânico); codex/gemini só
// restringem o que é instalado, sem bloquear a invocação (deploy-only).
const ENFORCEMENT_LABEL: Record<SkillEnforcement, string> = {
  hook: 'mecânico (hook)',
  'deploy-only': 'deploy-only',
}
const enforcementFor = (cli: SkillCli): string => ENFORCEMENT_LABEL[SKILL_ENFORCEMENT[cli]]

// Packs §item 2 — agent/hook não passam pelo SkillScanner (só veem SKILL.md); a única fonte
// de "instalado" pra esses dois tipos é o próprio catálogo (catalog:search já resolve
// `installed` por tipo via installedClisForCatalogItem, ver installByType.ts). Reusamos o
// mesmo canal do Marketplace com query vazia, filtrando pra type!=skill && installed.length>0.
// 'mcp'/'recipe' listados por completude do Record (schema F8 aceita os tipos) — ambos têm
// instalador (installByType.ts) e por isso PODEM aparecer aqui de fato (ex.: uma receita
// instalada do marketplace, antes de existir um cardápio dedicado de Receitas na UI).
const CATALOG_TYPE_LABEL: Record<CatalogItemType, string> = { skill: 'skill', agent: 'agent', hook: 'hook', mcp: 'mcp', recipe: 'receita' }

export function SkillsPanel({ onClose, embedded }: { onClose: () => void; embedded?: boolean }) {
  const [skills, setSkills] = useState<SkillInfo[]>([])
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [catalogInstalled, setCatalogInstalled] = useState<CatalogSearchResult[]>([])
  const [removingKey, setRemovingKey] = useState<string | null>(null)
  // hook mexe em settings.json → exige 1 clique de confirmação antes de remover de fato.
  const [confirmKey, setConfirmKey] = useState<string | null>(null)

  const load = useCallback(async () => {
    const list = await window.term.invoke('skills:scan', undefined)
    setSkills(list)
  }, [])

  const loadCatalogInstalled = useCallback(async () => {
    const r = await window.term.invoke('catalog:search', { query: '' })
    setCatalogInstalled(r.items.filter((it) => catalogItemType(it) !== 'skill' && it.installed.length > 0))
  }, [])

  useEffect(() => {
    void load()
    void loadCatalogInstalled()
    const off = window.term.onSkillsChanged(() => {
      void load()
      void loadCatalogInstalled()
    })
    return off
  }, [load, loadCatalogInstalled])

  async function remove(id: string, cli: SkillCli) {
    const list = await window.term.invoke('skills:uninstall', { id, cli })
    setSkills(list)
  }

  async function removeCatalogItem(item: CatalogSearchResult, cli: SkillCli) {
    const type = catalogItemType(item)
    const key = `${item.id}-${cli}`
    if (type === 'hook' && confirmKey !== key) {
      setConfirmKey(key)
      return
    }
    setConfirmKey(null)
    setRemovingKey(key)
    try {
      await window.term.invoke('catalog:uninstall', { id: item.id, type, cli })
      await loadCatalogInstalled()
    } finally {
      setRemovingKey(null)
    }
  }

  const selected = skills.find((s) => s.id === selectedId) ?? null

  const panel = (
      <div
        className={embedded ? 'flex h-full w-full flex-col text-sm' : 'flex h-[70vh] w-[40rem] flex-col rounded border border-zinc-700 bg-zinc-900 text-sm'}
        onClick={embedded ? undefined : (e) => e.stopPropagation()}
        data-testid="skills-panel"
      >
        <div className="flex items-center gap-2 border-b border-zinc-800 px-3 py-2">
          <span className="font-medium">Skills instaladas</span>
          {!embedded && (
            <button type="button" onClick={onClose} className="ml-auto text-xs text-zinc-400 hover:text-zinc-200">
              fechar
            </button>
          )}
        </div>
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
        <div className="max-h-40 min-h-0 overflow-y-auto border-t border-zinc-800" data-testid="catalog-installed-list">
          <div className="px-3 py-1 text-[10px] uppercase tracking-wide text-zinc-600">Agentes e hooks instalados</div>
          {catalogInstalled.length === 0 && (
            <div className="px-3 py-2 text-center text-xs text-zinc-600">nenhum agente ou hook instalado</div>
          )}
          {catalogInstalled.map((it) => {
            const type = catalogItemType(it)
            return (
              <div
                key={it.id}
                data-testid={`catalog-installed-${it.id}`}
                className="flex flex-wrap items-center gap-1.5 border-b border-zinc-800/60 px-3 py-1.5"
              >
                <span className="rounded bg-zinc-800 px-1 text-[10px] text-zinc-400">{CATALOG_TYPE_LABEL[type]}</span>
                <span className="truncate text-xs text-zinc-100">{it.name}</span>
                <div className="ml-auto flex items-center gap-1.5">
                  {type === 'recipe' ? (
                    // recipe não pertence a nenhum CLI (installByType.ts: uninstallRecipeItem
                    // ignora `cli`, RecipesStore é único por id) — 1 chip + 1 botão só, em vez
                    // de 1 por CLI selecionado (que viraria N botões "remover" no-op).
                    (() => {
                      const key = `${it.id}-${it.installed[0]}`
                      const removing = removingKey === key
                      return (
                        <span className="flex items-center gap-1">
                          <span className="rounded bg-zinc-800 px-1 text-[10px] text-zinc-300">Maestro</span>
                          <button
                            type="button"
                            data-testid={`catalog-remove-${it.id}`}
                            disabled={removing}
                            onClick={() => void removeCatalogItem(it, it.installed[0])}
                            className="shrink-0 text-[10px] text-zinc-500 hover:text-red-400 disabled:opacity-50"
                          >
                            {removing ? 'removendo…' : 'remover'}
                          </button>
                        </span>
                      )
                    })()
                  ) : (
                    it.installed.map((cli) => {
                      const key = `${it.id}-${cli}`
                      const confirming = type === 'hook' && confirmKey === key
                      return (
                        <span key={cli} className="flex items-center gap-1">
                          <span className="rounded bg-zinc-800 px-1 text-[10px] text-zinc-300">{CLI_LABEL[cli]}</span>
                          <button
                            type="button"
                            data-testid={`catalog-remove-${it.id}-${cli}`}
                            disabled={removingKey === key}
                            onClick={() => void removeCatalogItem(it, cli)}
                            className="shrink-0 text-[10px] text-zinc-500 hover:text-red-400 disabled:opacity-50"
                          >
                            {removingKey === key ? 'removendo…' : confirming ? 'confirmar remoção' : 'remover'}
                          </button>
                          {confirming && (
                            <button
                              type="button"
                              data-testid={`catalog-cancel-${it.id}-${cli}`}
                              onClick={() => setConfirmKey(null)}
                              className="shrink-0 text-[10px] text-zinc-600 hover:text-zinc-400"
                            >
                              cancelar
                            </button>
                          )}
                        </span>
                      )
                    })
                  )}
                </div>
              </div>
            )
          })}
        </div>
      </div>
  )

  if (embedded) return panel
  return (
    <div className="absolute inset-0 z-50 flex items-center justify-center bg-black/50" onClick={onClose}>
      {panel}
    </div>
  )
}
