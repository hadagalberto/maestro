import { render } from 'vitest-browser-react'
import { expect, test, vi, beforeEach } from 'vitest'
import { CatalogPanel } from './CatalogPanel'
import type { InventoryItem } from '@shared/ipc'

const MCPS: InventoryItem[] = [
  { kind: 'mcp', name: 'brave-search', cli: ['claude', 'codex'], scope: 'user' },
  { kind: 'mcp', name: 'github', cli: ['claude'], scope: 'project' },
]
const HOOKS: InventoryItem[] = [
  { kind: 'hook', event: 'PreToolUse', command: 'node gate.cjs', source: '/home/.claude/settings.json', cli: ['claude'], timeoutMs: 5000 },
]
const RULES: InventoryItem[] = [
  { kind: 'rule', sourceFile: '/home/.claude/settings.json', allow: 2, deny: 1, cli: 'claude', scope: 'user', entries: [] },
]
const TOOLS: InventoryItem[] = [
  { kind: 'tool', name: 'Bash', description: 'executa comandos de shell', cli: ['claude'] },
]
const PLUGINS: InventoryItem[] = [
  { kind: 'plugin', name: 'Super Plugin', description: 'faz coisas', group: 'acme', cli: ['claude'] },
]

let invoke: ReturnType<typeof vi.fn>

beforeEach(() => {
  invoke = vi.fn(async (ch: string, args?: unknown) => {
    if (ch === 'catalog:inventory') {
      const kind = (args as { kind: string }).kind
      if (kind === 'mcps') return MCPS
      if (kind === 'hooks') return HOOKS
      if (kind === 'rules') return RULES
      if (kind === 'tools') return TOOLS
      if (kind === 'plugins') return PLUGINS
    }
    return undefined
  })
  ;(window as unknown as { term: unknown }).term = { invoke }
})

test('abre na aba MCPs e lista itens com badges de CLI', async () => {
  const screen = await render(<CatalogPanel onClose={() => {}} />)
  await vi.waitFor(() => expect(invoke).toHaveBeenCalledWith('catalog:inventory', { kind: 'mcps' }))
  await expect.element(screen.getByTestId('inv-mcp-brave-search')).toBeVisible()
  await expect.element(screen.getByTestId('inv-mcp-github')).toBeVisible()
})

test('trocar de aba busca o kind certo e renderiza a tabela correspondente', async () => {
  const screen = await render(<CatalogPanel onClose={() => {}} />)
  await screen.getByTestId('catalog-tab-hooks').click()
  await vi.waitFor(() => expect(invoke).toHaveBeenCalledWith('catalog:inventory', { kind: 'hooks' }))
  await expect.element(screen.getByTestId('inv-hook-PreToolUse-0')).toBeVisible()

  await screen.getByTestId('catalog-tab-rules').click()
  await vi.waitFor(() => expect(invoke).toHaveBeenCalledWith('catalog:inventory', { kind: 'rules' }))
  await expect.element(screen.getByTestId('inv-rule-0')).toBeVisible()

  await screen.getByTestId('catalog-tab-tools').click()
  await vi.waitFor(() => expect(invoke).toHaveBeenCalledWith('catalog:inventory', { kind: 'tools' }))
  await expect.element(screen.getByTestId('inv-tool-Bash')).toBeVisible()

  await screen.getByTestId('catalog-tab-plugins').click()
  await vi.waitFor(() => expect(invoke).toHaveBeenCalledWith('catalog:inventory', { kind: 'plugins' }))
  await expect.element(screen.getByTestId('inv-plugin-Super Plugin')).toBeVisible()
})

test('busca filtra a tabela ativa client-side', async () => {
  const screen = await render(<CatalogPanel onClose={() => {}} />)
  await vi.waitFor(() => expect(invoke).toHaveBeenCalledWith('catalog:inventory', { kind: 'mcps' }))
  await screen.getByTestId('catalog-inventory-search').fill('github')
  await expect.element(screen.getByTestId('inv-mcp-github')).toBeVisible()
  await expect.element(screen.getByTestId('catalog-panel')).not.toContainHTML('inv-mcp-brave-search')
})

test('lista vazia mostra estado vazio', async () => {
  invoke = vi.fn(async () => [])
  ;(window as unknown as { term: unknown }).term = { invoke }
  const screen = await render(<CatalogPanel onClose={() => {}} />)
  await expect.element(screen.getByTestId('catalog-inventory-empty')).toBeVisible()
})

test('painel é somente leitura: não há nenhum botão de instalar/editar/remover', async () => {
  const screen = await render(<CatalogPanel onClose={() => {}} />)
  await vi.waitFor(() => expect(invoke).toHaveBeenCalledWith('catalog:inventory', { kind: 'mcps' }))
  const panel = screen.getByTestId('catalog-panel')
  await expect.element(panel).not.toContainHTML('data-testid="install-')
  await expect.element(panel).not.toContainHTML('data-testid="remove-')
})
