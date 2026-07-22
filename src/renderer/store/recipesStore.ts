import { create } from 'zustand'
import type { Recipe, RecipeInput } from '@shared/recipes'

interface RecipesUiStore {
  recipes: Recipe[]
  refresh: () => Promise<void>
  save: (recipe: RecipeInput) => Promise<Recipe[]>
  remove: (id: string) => Promise<Recipe[]>
}

export const useRecipes = create<RecipesUiStore>((set) => ({
  recipes: [],
  refresh: async () => { set({ recipes: await window.term.invoke('recipes:list', undefined) }) },
  save: async (recipe) => { const list = await window.term.invoke('recipes:save', { recipe }); set({ recipes: list }); return list },
  remove: async (id) => { const list = await window.term.invoke('recipes:delete', { id }); set({ recipes: list }); return list },
}))
