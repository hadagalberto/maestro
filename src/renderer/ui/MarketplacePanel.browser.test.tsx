import { render } from 'vitest-browser-react'
import { expect, test, vi, beforeEach } from 'vitest'
import { MarketplacePanel } from './MarketplacePanel'
import type { CatalogSearchResult, RegistrySourceConfig } from '@shared/ipc'

const ITEMS: CatalogSearchResult[] = [
  {
    id: 'git-worktrees', name: 'Git Worktrees', description: 'helpers de worktree', version: '1.0.0',
    tags: ['git'], clis: ['claude'], dir: 'skills/git-worktrees', files: ['SKILL.md'],
    type: 'skill', installed: ['claude'],
  },
  {
    id: 'reviewer-agent', name: 'Reviewer Agent', description: 'agente revisor', version: '1.0.0',
    tags: ['review'], clis: ['claude', 'codex'], dir: 'agents/reviewer-agent', files: ['agent.md'],
    type: 'agent', installed: [], license: 'MIT', author: 'alguém', source: 'github.com/x/reviewer-agent',
  },
  {
    id: 'pretooluse-gate', name: 'PreToolUse Gate', description: 'bloqueia comandos perigosos', version: '1.0.0',
    tags: ['security'], clis: ['claude'], dir: 'hooks/pretooluse-gate', files: ['hook.json'],
    type: 'hook', installed: [],
  },
  {
    id: 'weather-mcp', name: 'Weather MCP', description: 'consulta previsão do tempo', version: '1.0.0',
    tags: ['mcp'], clis: ['claude', 'codex'], dir: 'mcp/weather-mcp', files: ['mcp.json'],
    type: 'mcp', installed: [],
  },
]

const REGISTRIES: RegistrySourceConfig[] = [
  { id: 'default', name: 'Maestro (padrão)', url: 'https://reg.example', enabled: true },
]

let invoke: ReturnType<typeof vi.fn>

beforeEach(() => {
  invoke = vi.fn(async (ch: string, args?: unknown) => {
    if (ch === 'catalog:search') return { items: ITEMS, stale: false }
    if (ch === 'catalog:install') return { ok: true, skills: [] }
    if (ch === 'registries:list') return REGISTRIES
    void args
    return undefined
  })
  ;(window as unknown as { term: unknown }).term = { invoke }
})

test('cabeçalho mostra a contagem total e lista os 4 tipos', async () => {
  const screen = await render(<MarketplacePanel onClose={() => {}} />)
  await vi.waitFor(() => expect(invoke).toHaveBeenCalledWith('catalog:search', { query: '' }))
  await expect.element(screen.getByTestId('marketplace-title')).toHaveTextContent('Marketplace — 4 componentes')
  await expect.element(screen.getByTestId('marketplace-item-git-worktrees')).toBeVisible()
  await expect.element(screen.getByTestId('marketplace-item-reviewer-agent')).toBeVisible()
  await expect.element(screen.getByTestId('marketplace-item-pretooluse-gate')).toBeVisible()
  await expect.element(screen.getByTestId('marketplace-item-weather-mcp')).toBeVisible()
  await expect.element(screen.getByTestId('type-badge-skill').first()).toBeVisible()
  await expect.element(screen.getByTestId('type-badge-mcp').first()).toBeVisible()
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

  await screen.getByTestId('marketplace-filter-mcp').click()
  await expect.element(screen.getByTestId('marketplace-title')).toHaveTextContent('Marketplace — 1 componente')
  await expect.element(screen.getByTestId('marketplace-item-weather-mcp')).toBeVisible()
  await expect.element(screen.getByTestId('marketplace-results')).not.toContainHTML('marketplace-item-pretooluse-gate')

  await screen.getByTestId('marketplace-filter-all').click()
  await expect.element(screen.getByTestId('marketplace-title')).toHaveTextContent('Marketplace — 4 componentes')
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

// F8 (MCP install) — instalar um item type=mcp exige confirmação extra: 1º clique arma o
// aviso de segurança (sem chamar catalog:install), 2º clique ("confirmar instalação") instala.
test('instalar item mcp exige confirmação extra (aviso de segurança) antes de chamar catalog:install', async () => {
  const screen = await render(<MarketplacePanel onClose={() => {}} />)
  await vi.waitFor(() => expect(invoke).toHaveBeenCalledWith('catalog:search', { query: '' }))

  await screen.getByTestId('install-weather-mcp').click()
  expect(invoke).not.toHaveBeenCalledWith('catalog:install', expect.anything())
  await expect.element(screen.getByTestId('mcp-install-warning-weather-mcp')).toBeVisible()
  await expect.element(screen.getByTestId('install-weather-mcp')).toHaveTextContent('confirmar instalação')

  await screen.getByTestId('install-weather-mcp').click()
  await vi.waitFor(() => {
    expect(invoke).toHaveBeenCalledWith('catalog:install', { id: 'weather-mcp', cli: 'claude' })
  })
})

test('outros tipos (agent/hook/skill) instalam direto, sem aviso de mcp', async () => {
  const screen = await render(<MarketplacePanel onClose={() => {}} />)
  await vi.waitFor(() => expect(invoke).toHaveBeenCalledWith('catalog:search', { query: '' }))

  await screen.getByTestId('install-git-worktrees').click()
  await vi.waitFor(() => {
    expect(invoke).toHaveBeenCalledWith('catalog:install', { id: 'git-worktrees', cli: 'claude' })
  })
  await expect.element(screen.getByTestId('mcp-install-warning-git-worktrees')).not.toBeInTheDocument()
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

// F8 (App schema+multi) — badge de licença/autor/fonte no item que os declara.
test('badge de licença/autor/fonte aparece só no item que declara esses campos', async () => {
  const screen = await render(<MarketplacePanel onClose={() => {}} />)
  await vi.waitFor(() => expect(invoke).toHaveBeenCalledWith('catalog:search', { query: '' }))
  await expect.element(screen.getByTestId('license-reviewer-agent')).toHaveTextContent('MIT')
  await expect.element(screen.getByTestId('author-reviewer-agent')).toHaveTextContent('alguém')
  await expect.element(screen.getByTestId('source-reviewer-agent')).toBeVisible()
  await expect.element(screen.getByTestId('license-git-worktrees')).not.toBeInTheDocument()
})

// F8 — aba Fontes (multi-registry): lista, adiciona, ativa/desativa, remove.
test('aba Fontes lista as fontes configuradas via registries:list', async () => {
  const screen = await render(<MarketplacePanel onClose={() => {}} />)
  await screen.getByTestId('marketplace-tab-fontes').click()
  await vi.waitFor(() => expect(invoke).toHaveBeenCalledWith('registries:list', undefined))
  await expect.element(screen.getByTestId('registry-default')).toHaveTextContent('Maestro (padrão)')
  await expect.element(screen.getByTestId('registries-trusted-warning')).toBeVisible()
})

test('aba Fontes: adicionar fonte chama registries:add e a lista some do formulário em sucesso', async () => {
  const added: RegistrySourceConfig[] = [...REGISTRIES, { id: 'meu-fork', name: 'Meu Fork', url: 'https://fork.example', enabled: true }]
  invoke = vi.fn(async (ch: string, args?: unknown) => {
    if (ch === 'catalog:search') return { items: ITEMS, stale: false }
    if (ch === 'registries:list') return REGISTRIES
    if (ch === 'registries:add') return { ok: true, registries: added }
    void args
    return undefined
  })
  ;(window as unknown as { term: unknown }).term = { invoke }

  const screen = await render(<MarketplacePanel onClose={() => {}} />)
  await screen.getByTestId('marketplace-tab-fontes').click()
  await vi.waitFor(() => expect(invoke).toHaveBeenCalledWith('registries:list', undefined))

  await screen.getByTestId('registry-new-name').fill('Meu Fork')
  await screen.getByTestId('registry-new-url').fill('https://fork.example')
  await screen.getByTestId('registry-add-submit').click()

  await vi.waitFor(() => {
    expect(invoke).toHaveBeenCalledWith('registries:add', { name: 'Meu Fork', url: 'https://fork.example' })
  })
  await expect.element(screen.getByTestId('registry-meu-fork')).toBeVisible()
})

test('aba Fontes: registries:add com erro mostra a mensagem sem limpar o formulário', async () => {
  invoke = vi.fn(async (ch: string, args?: unknown) => {
    if (ch === 'catalog:search') return { items: ITEMS, stale: false }
    if (ch === 'registries:list') return REGISTRIES
    if (ch === 'registries:add') return { ok: false, message: 'já existe uma fonte com essa url', registries: REGISTRIES }
    void args
    return undefined
  })
  ;(window as unknown as { term: unknown }).term = { invoke }

  const screen = await render(<MarketplacePanel onClose={() => {}} />)
  await screen.getByTestId('marketplace-tab-fontes').click()
  await vi.waitFor(() => expect(invoke).toHaveBeenCalledWith('registries:list', undefined))

  await screen.getByTestId('registry-new-name').fill('Dup')
  await screen.getByTestId('registry-new-url').fill('https://reg.example')
  await screen.getByTestId('registry-add-submit').click()

  await expect.element(screen.getByTestId('registries-error')).toHaveTextContent('já existe uma fonte com essa url')
})

// F8 (Harness automático §7.1) — type=recipe instala no RecipesStore, não num CLI: badge
// "instala no Maestro" no lugar dos badges por CLI, e o detalhe não lista "CLIs compatíveis".
test('filtro por receita mostra o badge "instala no Maestro" e o detalhe some com CLIs compatíveis', async () => {
  const recipeItem: CatalogSearchResult = {
    id: 'mst-triagem-bug', name: 'Triagem de Bug', description: 'squad de repro + correção', version: '1.0.0',
    tags: ['fix'], clis: ['claude', 'codex', 'gemini'], dir: 'recipes/mst-triagem-bug', files: ['recipe.json'],
    type: 'recipe', installed: [],
  }
  invoke = vi.fn(async (ch: string, args?: unknown) => {
    if (ch === 'catalog:search') return { items: [...ITEMS, recipeItem], stale: false }
    if (ch === 'catalog:install') return { ok: true, skills: [] }
    void args
    return undefined
  })
  ;(window as unknown as { term: unknown }).term = { invoke }

  const screen = await render(<MarketplacePanel onClose={() => {}} />)
  await vi.waitFor(() => expect(invoke).toHaveBeenCalledWith('catalog:search', { query: '' }))

  await screen.getByTestId('marketplace-filter-recipe').click()
  await expect.element(screen.getByTestId('marketplace-title')).toHaveTextContent('Marketplace — 1 componente')
  await expect.element(screen.getByTestId('marketplace-item-mst-triagem-bug')).toBeVisible()
  await expect.element(screen.getByTestId('recipe-target-mst-triagem-bug')).toHaveTextContent('instala no Maestro')

  await screen.getByTestId('marketplace-item-mst-triagem-bug').click()
  await expect.element(screen.getByTestId('marketplace-detail-recipe-note')).toBeVisible()

  await screen.getByTestId('install-mst-triagem-bug').click()
  await vi.waitFor(() => {
    expect(invoke).toHaveBeenCalledWith('catalog:install', { id: 'mst-triagem-bug', cli: 'claude' })
  })
})

test('aba Fontes: toggle chama registries:toggle e remover chama registries:remove', async () => {
  const disabled: RegistrySourceConfig[] = [{ ...REGISTRIES[0]!, enabled: false }]
  invoke = vi.fn(async (ch: string, args?: unknown) => {
    if (ch === 'catalog:search') return { items: ITEMS, stale: false }
    if (ch === 'registries:list') return REGISTRIES
    if (ch === 'registries:toggle') return disabled
    if (ch === 'registries:remove') return []
    void args
    return undefined
  })
  ;(window as unknown as { term: unknown }).term = { invoke }

  const screen = await render(<MarketplacePanel onClose={() => {}} />)
  await screen.getByTestId('marketplace-tab-fontes').click()
  await vi.waitFor(() => expect(invoke).toHaveBeenCalledWith('registries:list', undefined))

  await screen.getByTestId('registry-toggle-default').click()
  await vi.waitFor(() => {
    expect(invoke).toHaveBeenCalledWith('registries:toggle', { id: 'default', enabled: false })
  })

  await screen.getByTestId('registry-remove-default').click()
  await vi.waitFor(() => {
    expect(invoke).toHaveBeenCalledWith('registries:remove', { id: 'default' })
  })
})
