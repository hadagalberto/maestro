import { render } from 'vitest-browser-react'
import { expect, test, vi, beforeEach } from 'vitest'
import { RecipesPanel } from './RecipesPanel'
import { useRecipes } from '../store/recipesStore'
import type { Recipe } from '@shared/recipes'

const builtin: Recipe = {
  id: 'builtin-x', name: 'Site Factory', mode: 'squad',
  roster: [{ role: 'orchestrator' }],
  intake: [{ id: 'a', label: 'Público-alvo', value: 'startups' }, { id: 'b', label: 'CTA' }],
  gates: [{ id: 'g1', label: 'Aprovar styleboard' }],
  builtin: true, createdAt: 1, updatedAt: 1,
}
const custom: Recipe = {
  id: 'r1', name: 'Minha receita', mode: 'free', roster: [{ role: 'executor' }], intake: [], gates: [], createdAt: 1, updatedAt: 1,
}

beforeEach(() => {
  ;(window as unknown as { term: unknown }).term = {
    invoke: vi.fn().mockImplementation((ch: string, args: { recipe?: Recipe }) => {
      if (ch === 'recipes:list') return Promise.resolve([builtin, custom])
      if (ch === 'recipes:save') return Promise.resolve([builtin, custom, { ...args.recipe, id: 'new-id', createdAt: 1, updatedAt: 1 }])
      if (ch === 'recipes:delete') return Promise.resolve([builtin])
      return Promise.resolve([])
    }),
    onRecipesChanged: vi.fn().mockReturnValue(() => {}),
    onCronChanged: vi.fn().mockReturnValue(() => {}),
  }
  useRecipes.setState({ recipes: [] })
})

test('builtin mostra badge "da casa"; excluir fica desabilitado', async () => {
  const screen = await render(<RecipesPanel onClose={() => {}} />)
  await expect.element(screen.getByTestId('badge-builtin-builtin-x')).toBeVisible()
  await screen.getByTestId('recipe-builtin-x').click()
  await expect.element(screen.getByTestId('delete-builtin-x')).toBeDisabled()
})

test('receita salva (não-builtin) não tem badge "da casa"; excluir habilitado', async () => {
  const screen = await render(<RecipesPanel onClose={() => {}} />)
  await screen.getByTestId('recipe-r1').click()
  await expect.element(screen.getByTestId('badge-builtin-r1')).not.toBeInTheDocument()
  await expect.element(screen.getByTestId('delete-r1')).not.toBeDisabled()
})

test('expandir mostra intake (marcando pré-preenchidos) e gates', async () => {
  const screen = await render(<RecipesPanel onClose={() => {}} />)
  await screen.getByTestId('recipe-builtin-x').click()
  await expect.element(screen.getByTestId('intake-builtin-x-a')).toHaveTextContent('startups')
  await expect.element(screen.getByTestId('intake-builtin-x-b')).toBeVisible()
  await expect.element(screen.getByText('Aprovar styleboard')).toBeVisible()
})

test('duplicar chama recipes:save com id ausente e nome "Cópia de …"', async () => {
  const screen = await render(<RecipesPanel onClose={() => {}} />)
  await screen.getByTestId('recipe-builtin-x').click()
  await screen.getByTestId('duplicate-builtin-x').click()
  const invoke = window.term.invoke as ReturnType<typeof vi.fn>
  const call = invoke.mock.calls.find((c) => c[0] === 'recipes:save')
  expect(call).toBeTruthy()
  expect(call![1].recipe).toMatchObject({ name: 'Cópia de Site Factory', mode: 'squad' })
  expect(call![1].recipe.id).toBeUndefined()
})

test('excluir chama recipes:delete para receita não-builtin', async () => {
  const screen = await render(<RecipesPanel onClose={() => {}} />)
  await screen.getByTestId('recipe-r1').click()
  await screen.getByTestId('delete-r1').click()
  const invoke = window.term.invoke as ReturnType<typeof vi.fn>
  expect(invoke).toHaveBeenCalledWith('recipes:delete', { id: 'r1' })
})

test('usar chama onUseRecipe com a receita', async () => {
  const onUseRecipe = vi.fn()
  const screen = await render(<RecipesPanel onClose={() => {}} onUseRecipe={onUseRecipe} />)
  await screen.getByTestId('recipe-builtin-x').click()
  await screen.getByTestId('use-builtin-x').click()
  expect(onUseRecipe).toHaveBeenCalledWith(expect.objectContaining({ id: 'builtin-x' }))
})

test('aba Agendamentos troca para o CronPanel', async () => {
  const screen = await render(<RecipesPanel onClose={() => {}} />)
  await screen.getByTestId('tab-agendamentos').click()
  await expect.element(screen.getByTestId('cron-panel')).toBeVisible()
})
