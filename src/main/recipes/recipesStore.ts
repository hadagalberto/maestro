import ElectronStore from 'electron-store'
import { randomUUID } from 'node:crypto'
import type { Recipe, RecipeInput } from '@shared/recipes'
import { BUILTIN_RECIPES } from '@shared/builtinRecipes'

const Store = (ElectronStore as unknown as { default?: typeof ElectronStore }).default ?? ElectronStore
const CAP = 100

const READ_ONLY_MESSAGE = 'receita da casa é somente leitura — duplique para editar'

export class RecipesStore {
  private store = new Store<{ recipes: Recipe[] }>({ name: 'maestro-recipes' })

  private isBuiltin(id: string): boolean {
    return BUILTIN_RECIPES.some((r) => r.id === id)
  }

  private saved(): Recipe[] {
    return this.store.get('recipes') ?? []
  }

  /** builtins primeiro, depois MRU (updatedAt desc) — builtins nunca vão ao disco. */
  list(): Recipe[] {
    const saved = [...this.saved()].sort((a, b) => b.updatedAt - a.updatedAt)
    return [...BUILTIN_RECIPES, ...saved]
  }

  get(id: string): Recipe | null {
    const builtin = BUILTIN_RECIPES.find((r) => r.id === id)
    if (builtin) return builtin
    return this.saved().find((r) => r.id === id) ?? null
  }

  /** upsert por id; id builtin → Error; nova além do CAP → Error (nunca descarte silencioso). */
  save(input: RecipeInput): Recipe {
    if (input.id && this.isBuiltin(input.id)) throw new Error(READ_ONLY_MESSAGE)
    const saved = this.saved()
    const now = Date.now()

    if (input.id) {
      const idx = saved.findIndex((r) => r.id === input.id)
      if (idx >= 0) {
        const updated: Recipe = {
          id: input.id,
          name: input.name,
          description: input.description,
          mode: input.mode,
          roster: input.roster,
          intake: input.intake,
          gates: input.gates,
          createdAt: saved[idx].createdAt,
          updatedAt: now,
        }
        const next = saved.map((r, i) => (i === idx ? updated : r))
        this.store.set('recipes', next)
        return updated
      }
    }

    if (saved.length >= CAP) throw new Error('limite de 100 receitas atingido')
    const recipe: Recipe = {
      id: input.id ?? randomUUID(),
      name: input.name,
      description: input.description,
      mode: input.mode,
      roster: input.roster,
      intake: input.intake,
      gates: input.gates,
      createdAt: now,
      updatedAt: now,
    }
    this.store.set('recipes', [...saved, recipe])
    return recipe
  }

  /** id builtin → Error; inexistente → false. */
  delete(id: string): boolean {
    if (this.isBuiltin(id)) throw new Error(READ_ONLY_MESSAGE)
    const saved = this.saved()
    const next = saved.filter((r) => r.id !== id)
    if (next.length === saved.length) return false
    this.store.set('recipes', next)
    return true
  }
}
