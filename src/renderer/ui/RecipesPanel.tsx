import { useEffect, useState } from 'react'
import type { Recipe } from '@shared/recipes'
import { useRecipes } from '../store/recipesStore'
import { CronPanel } from './CronPanel'

function CardapioTab({ onUseRecipe }: { onUseRecipe?: (recipe: Recipe) => void }) {
  const { recipes, refresh, save, remove } = useRecipes()
  const [expandedId, setExpandedId] = useState<string | null>(null)

  useEffect(() => {
    void refresh()
    const off = window.term.onRecipesChanged(() => void refresh())
    return off
  }, [refresh])

  async function duplicate(r: Recipe) {
    await save({
      name: `Cópia de ${r.name}`,
      description: r.description,
      mode: r.mode,
      roster: r.roster,
      intake: r.intake,
      gates: r.gates,
    })
  }

  return (
    <div className="min-h-0 flex-1 overflow-y-auto" data-testid="recipes-list">
      {recipes.length === 0 && (
        <div className="px-3 py-4 text-center text-xs text-zinc-600">nenhuma receita</div>
      )}
      {recipes.map((r) => {
        const expanded = expandedId === r.id
        return (
          <div key={r.id} className="border-b border-zinc-800/60">
            <button
              type="button"
              data-testid={`recipe-${r.id}`}
              onClick={() => setExpandedId(expanded ? null : r.id)}
              className="flex w-full items-center gap-2 px-3 py-2 text-left"
            >
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="truncate text-xs font-medium text-zinc-100">{r.name}</span>
                  {r.builtin && (
                    <span data-testid={`badge-builtin-${r.id}`} className="rounded bg-zinc-800 px-1 text-[10px] text-amber-400">
                      da casa
                    </span>
                  )}
                  <span className="text-[10px] text-zinc-500">{r.mode} · {r.roster.length} agente(s)</span>
                </div>
                {r.description && <div className="truncate text-[11px] text-zinc-500">{r.description}</div>}
              </div>
            </button>
            {expanded && (
              <div className="space-y-2 border-t border-zinc-800/60 bg-zinc-950/40 px-3 py-2" data-testid={`recipe-detail-${r.id}`}>
                {r.intake.length > 0 && (
                  <div>
                    <div className="mb-1 text-[10px] uppercase text-zinc-500">Intake</div>
                    <ul className="space-y-0.5 text-[11px]">
                      {r.intake.map((f) => (
                        <li key={f.id} data-testid={`intake-${r.id}-${f.id}`} className="flex items-center gap-1.5">
                          <span className={f.value ? 'text-zinc-500' : 'text-amber-400'}>{f.value ? '●' : '○'}</span>
                          <span className="text-zinc-300">{f.label}</span>
                          {f.value && <span className="truncate text-zinc-500">— {f.value}</span>}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                {r.gates.length > 0 && (
                  <div>
                    <div className="mb-1 text-[10px] uppercase text-zinc-500">Gates</div>
                    <ul className="space-y-0.5 text-[11px] text-zinc-300">
                      {r.gates.map((g) => <li key={g.id}>{g.label}</li>)}
                    </ul>
                  </div>
                )}
                <div className="flex justify-end gap-2 pt-1">
                  <button
                    type="button"
                    data-testid={`duplicate-${r.id}`}
                    onClick={() => void duplicate(r)}
                    className="rounded bg-zinc-800 px-2 py-0.5 text-[11px] text-zinc-200"
                  >
                    duplicar
                  </button>
                  <button
                    type="button"
                    data-testid={`delete-${r.id}`}
                    disabled={r.builtin}
                    onClick={() => void remove(r.id)}
                    className="rounded bg-zinc-800 px-2 py-0.5 text-[11px] text-zinc-200 disabled:opacity-40"
                    title={r.builtin ? 'receita da casa é somente leitura' : undefined}
                  >
                    excluir
                  </button>
                  <button
                    type="button"
                    data-testid={`use-${r.id}`}
                    onClick={() => onUseRecipe?.(r)}
                    className="rounded bg-sky-700 px-2 py-0.5 text-[11px] text-white"
                  >
                    usar
                  </button>
                </div>
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}

export function RecipesPanel({
  onClose, onUseRecipe, embedded,
}: {
  onClose: () => void
  onUseRecipe?: (recipe: Recipe) => void
  embedded?: boolean
}) {
  const [tab, setTab] = useState<'cardapio' | 'agendamentos'>('cardapio')

  const panel = (
      <div
        className={embedded ? 'flex h-full w-full flex-col text-sm' : 'flex h-[70vh] w-[40rem] flex-col rounded border border-zinc-700 bg-zinc-900 text-sm'}
        onClick={embedded ? undefined : (e) => e.stopPropagation()}
        data-testid="recipes-panel"
      >
        <div className="flex items-center gap-2 border-b border-zinc-800 px-3 py-2">
          <span className="font-medium">Receitas</span>
          {!embedded && (
            <button type="button" onClick={onClose} className="ml-auto text-xs text-zinc-400 hover:text-zinc-200">
              fechar
            </button>
          )}
        </div>
        <div className="flex border-b border-zinc-800">
          <button
            type="button"
            data-testid="tab-cardapio"
            onClick={() => setTab('cardapio')}
            className={`px-3 py-1.5 text-xs ${tab === 'cardapio' ? 'border-b-2 border-sky-500 text-zinc-100' : 'text-zinc-500'}`}
          >
            Cardápio
          </button>
          <button
            type="button"
            data-testid="tab-agendamentos"
            onClick={() => setTab('agendamentos')}
            className={`px-3 py-1.5 text-xs ${tab === 'agendamentos' ? 'border-b-2 border-sky-500 text-zinc-100' : 'text-zinc-500'}`}
          >
            Agendamentos
          </button>
        </div>
        {tab === 'cardapio' ? <CardapioTab onUseRecipe={onUseRecipe} /> : <CronPanel />}
      </div>
  )

  if (embedded) return panel
  return (
    <div className="absolute inset-0 z-50 flex items-center justify-center bg-black/50" onClick={onClose}>
      {panel}
    </div>
  )
}
