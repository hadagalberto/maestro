import { render } from 'vitest-browser-react'
import { expect, test, vi, beforeEach } from 'vitest'
import { MarketplacePanel } from './MarketplacePanel'
import type { CatalogSearchResult } from '@shared/ipc'

const ITEMS: CatalogSearchResult[] = [
  {
    id: 'git-worktrees', name: 'Git Worktrees', description: 'helpers de worktree', version: '1.0.0',
    tags: ['git'], clis: ['claude'], dir: 'skills/git-worktrees', files: ['SKILL.md'],
    type: 'skill', installed: ['claude'],
  },
  {
    id: 'reviewer-agent', name: 'Reviewer Agent', description: 'agente revisor', version: '1.0.0',
    tags: ['review'], clis: ['claude', 'codex'], dir: 'agents/reviewer-agent', files: ['agent.md'],
    type: 'agent', installed: [],
  },
  {
    id: 'pretooluse-gate', name: 'PreToolUse Gate', description: 'bloqueia comandos perigosos', version: '1.0.0',
    tags: ['security'], clis: ['claude'], dir: 'hooks/pretooluse-gate', files: ['hook.json'],
    type: 'hook', installed: [],
  },
]

let invoke: ReturnType<typeof vi.fn>

beforeEach(() => {
  invoke = vi.fn(async (ch: string, args?: unknown) => {
    if (ch === 'catalog:search') return { items: ITEMS, stale: false }
    if (ch === 'catalog:install') return { ok: true, skills: [] }
    void args
    return undefined
  })
  ;(window as unknown as { term: unknown }).term = { invoke }
})

test('cabeçalho mostra a contagem total e lista os 3 tipos', async () => {
  const screen = await render(<MarketplacePanel onClose={() => {}} />)
  await vi.waitFor(() => expect(invoke).toHaveBeenCalledWith('catalog:search', { query: '' }))
  await expect.element(screen.getByTestId('marketplace-title')).toHaveTextContent('Marketplace — 3 componentes')
  await expect.element(screen.getByTestId('marketplace-item-git-worktrees')).toBeVisible()
  await expect.element(screen.getByTestId('marketplace-item-reviewer-agent')).toBeVisible()
  await expect.element(screen.getByTestId('marketplace-item-pretooluse-gate')).toBeVisible()
  await expect.element(screen.getByTestId('type-badge-skill').first()).toBeVisible()
})

test('filtro por tipo restringe a lista e atualiza a contagem', async () => {
  const screen = await render(<MarketplacePanel onClose={() => {}} />)
  await vi.waitFor(() => expect(invoke).toHaveBeenCalledWith('catalog:search', { query: '' }))

  await screen.getByTestId('marketplace-filter-agent').click()
  await expect.element(screen.getByTestId('marketplace-title')).toHaveTextContent('Marketplace — 1 componente')
  await expect.element(screen.getByTestId('marketplace-item-reviewer-agent')).toBeVisible()
  await expect.element(screen.getByTestId('marketplace-results')).not.toContainHTML('marketplace-item-git-worktrees')

  await screen.getByTestId('marketplace-filter-hook').click()
  await expect.element(screen.getByTestId('marketplace-item-pretooluse-gate')).toBeVisible()

  await screen.getByTestId('marketplace-filter-all').click()
  await expect.element(screen.getByTestId('marketplace-title')).toHaveTextContent('Marketplace — 3 componentes')
})

test('badge instalado aparece só pro CLI alvo que já tem o item instalado', async () => {
  const screen = await render(<MarketplacePanel onClose={() => {}} />)
  await vi.waitFor(() => expect(invoke).toHaveBeenCalledWith('catalog:search', { query: '' }))
  await expect.element(screen.getByTestId('installed-git-worktrees')).toBeVisible()
})

test('botão instalar chama catalog:install roteado pelo tipo do item (agent/hook/skill)', async () => {
  const screen = await render(<MarketplacePanel onClose={() => {}} />)
  await vi.waitFor(() => expect(invoke).toHaveBeenCalledWith('catalog:search', { query: '' }))

  await screen.getByTestId('install-reviewer-agent').click()
  await vi.waitFor(() => {
    expect(invoke).toHaveBeenCalledWith('catalog:install', { id: 'reviewer-agent', cli: 'claude' })
  })

  await screen.getByTestId('install-pretooluse-gate').click()
  await vi.waitFor(() => {
    expect(invoke).toHaveBeenCalledWith('catalog:install', { id: 'pretooluse-gate', cli: 'claude' })
  })
})

test('busca live dispara catalog:search com debounce', async () => {
  const screen = await render(<MarketplacePanel onClose={() => {}} />)
  await vi.waitFor(() => expect(invoke).toHaveBeenCalledWith('catalog:search', { query: '' }))
  invoke.mockClear()
  await screen.getByTestId('marketplace-search-input').fill('worktree')
  await vi.waitFor(() => {
    expect(invoke).toHaveBeenCalledWith('catalog:search', { query: 'worktree' })
  }, { timeout: 1000 })
})

test('banner stale aparece quando catalog:search devolve stale:true', async () => {
  invoke = vi.fn(async () => ({ items: [], stale: true }))
  ;(window as unknown as { term: unknown }).term = { invoke }
  const screen = await render(<MarketplacePanel onClose={() => {}} />)
  await expect.element(screen.getByTestId('marketplace-stale-banner')).toBeVisible()
})

test('clicar num item abre o detalhe com descrição, arquivos e CLIs compatíveis', async () => {
  const screen = await render(<MarketplacePanel onClose={() => {}} />)
  await vi.waitFor(() => expect(invoke).toHaveBeenCalledWith('catalog:search', { query: '' }))
  await screen.getByTestId('marketplace-item-reviewer-agent').click()
  await expect.element(screen.getByTestId('marketplace-detail')).toHaveTextContent('agente revisor')
  await expect.element(screen.getByTestId('marketplace-detail')).toHaveTextContent('agents/reviewer-agent/agent.md')
})

test('botão atualizar chama catalog:refresh e depois catalog:search com a query corrente', async () => {
  const screen = await render(<MarketplacePanel onClose={() => {}} />)
  await vi.waitFor(() => expect(invoke).toHaveBeenCalledWith('catalog:search', { query: '' }))

  await screen.getByTestId('marketplace-search-input').fill('worktree')
  await vi.waitFor(() => expect(invoke).toHaveBeenCalledWith('catalog:search', { query: 'worktree' }))
  invoke.mockClear()

  await screen.getByTestId('marketplace-refresh').click()
  await vi.waitFor(() => {
    const calls = invoke.mock.calls.map((c) => c[0])
    expect(calls).toContain('catalog:refresh')
    expect(calls).toContain('catalog:search')
  })
  expect(invoke).toHaveBeenCalledWith('catalog:search', { query: 'worktree' })
})

test('banner stale some depois que o retry no banner traz dados frescos', async () => {
  let stale = true
  invoke = vi.fn(async (ch: string) => {
    if (ch === 'catalog:refresh') { stale = false; return { ok: true, stale: false } }
    if (ch === 'catalog:search') return { items: ITEMS, stale }
    return undefined
  })
  ;(window as unknown as { term: unknown }).term = { invoke }

  const screen = await render(<MarketplacePanel onClose={() => {}} />)
  await expect.element(screen.getByTestId('marketplace-stale-banner')).toBeVisible()

  await screen.getByTestId('marketplace-stale-retry').click()
  await vi.waitFor(() => expect(invoke).toHaveBeenCalledWith('catalog:refresh', undefined))
  await expect.element(screen.getByTestId('marketplace-stale-banner')).not.toBeInTheDocument()
})
