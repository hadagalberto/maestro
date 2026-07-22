import { describe, it, expect, vi, beforeEach } from 'vitest'

const { mockStore, data } = vi.hoisted(() => {
  const data: Record<string, unknown> = {}
  const mockStore = { get: (k: string) => data[k], set: vi.fn((k: string, v: unknown) => { data[k] = v }) }
  return { mockStore, data }
})
vi.mock('electron-store', () => ({ default: vi.fn(function () { return mockStore }) }))

import { RecipesStore } from './recipesStore'
import { BUILTIN_RECIPES } from '@shared/builtinRecipes'
import type { RecipeInput } from '@shared/recipes'

beforeEach(() => { for (const k of Object.keys(data)) delete data[k]; mockStore.set.mockClear() })

function input(over: Partial<RecipeInput> = {}): RecipeInput {
  return { name: 'Minha receita', mode: 'free', roster: [{ role: 'executor' }], intake: [], gates: [], ...over }
}

describe('RecipesStore', () => {
  it('list() traz builtins primeiro, depois salvas', () => {
    const s = new RecipesStore()
    const saved = s.save(input({ name: 'Custom' }))
    const list = s.list()
    expect(list.slice(0, BUILTIN_RECIPES.length).map((r) => r.id)).toEqual(BUILTIN_RECIPES.map((r) => r.id))
    expect(list.find((r) => r.id === saved.id)).toBeTruthy()
  })

  it('salvas ordenadas por updatedAt desc (MRU)', () => {
    const s = new RecipesStore()
    const a = s.save(input({ name: 'A' }))
    vi.useFakeTimers()
    vi.advanceTimersByTime(10)
    const b = s.save(input({ name: 'B' }))
    vi.useRealTimers()
    const saved = s.list().filter((r) => !r.builtin)
    expect(saved[0].id).toBe(b.id)
    expect(saved[1].id).toBe(a.id)
  })

  it('get() encontra builtin e salva; null se inexistente', () => {
    const s = new RecipesStore()
    expect(s.get(BUILTIN_RECIPES[0].id)?.builtin).toBe(true)
    const saved = s.save(input())
    expect(s.get(saved.id)?.name).toBe('Minha receita')
    expect(s.get('nope')).toBeNull()
  })

  it('save sem id cria nova com id gerado', () => {
    const s = new RecipesStore()
    const r = s.save(input())
    expect(r.id).toBeTruthy()
    expect(r.createdAt).toBeGreaterThan(0)
    expect(r.updatedAt).toBe(r.createdAt)
  })

  it('save com id existente faz upsert (atualiza, preserva createdAt)', () => {
    const s = new RecipesStore()
    const created = s.save(input({ name: 'v1' }))
    const updated = s.save(input({ id: created.id, name: 'v2' }))
    expect(updated.id).toBe(created.id)
    expect(updated.name).toBe('v2')
    expect(updated.createdAt).toBe(created.createdAt)
    expect(s.list().filter((r) => !r.builtin)).toHaveLength(1)
  })

  it('save com id de builtin lança erro (somente leitura)', () => {
    const s = new RecipesStore()
    expect(() => s.save(input({ id: BUILTIN_RECIPES[0].id }))).toThrow(/somente leitura/)
  })

  it('save nova acima do CAP (100) lança erro explícito', () => {
    const s = new RecipesStore()
    for (let i = 0; i < 100; i++) s.save(input({ name: `r${i}` }))
    expect(() => s.save(input({ name: 'excede' }))).toThrow(/limite de 100 receitas/)
  })

  it('delete remove receita salva; inexistente → false', () => {
    const s = new RecipesStore()
    const r = s.save(input())
    expect(s.delete(r.id)).toBe(true)
    expect(s.get(r.id)).toBeNull()
    expect(s.delete('ghost')).toBe(false)
  })

  it('delete de builtin lança erro (somente leitura)', () => {
    const s = new RecipesStore()
    expect(() => s.delete(BUILTIN_RECIPES[0].id)).toThrow(/somente leitura/)
  })
})
