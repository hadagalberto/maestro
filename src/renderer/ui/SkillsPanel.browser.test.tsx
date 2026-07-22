import { render } from 'vitest-browser-react'
import { expect, test, vi, beforeEach } from 'vitest'
import { SkillsPanel } from './SkillsPanel'
import type { SkillInfo, CatalogSearchResult } from '@shared/ipc'

const SKILLS: SkillInfo[] = [
  {
    id: 'git-worktrees',
    name: 'Git Worktrees',
    description: 'helpers de worktree',
    version: '1.0.0',
    presences: [
      { cli: 'claude', scope: 'user', path: '/home/.claude/skills/git-worktrees/SKILL.md', managedByMaestro: true },
    ],
  },
  {
    id: 'legacy',
    name: 'legacy',
    description: '',
    presences: [
      { cli: 'claude', scope: 'project', path: '/proj/.claude/skills/legacy/SKILL.md', managedByMaestro: false },
    ],
    warnings: ['frontmatter inválido'],
  },
]

const CATALOG_ITEMS: CatalogSearchResult[] = [
  {
    id: 'git-worktrees', name: 'Git Worktrees', description: 'helpers de worktree', version: '1.0.0',
    tags: ['git'], clis: ['claude'], dir: 'skills/git-worktrees', files: ['SKILL.md'],
    installed: ['claude'],
  },
  {
    id: 'other-skill', name: 'Other Skill', description: 'algo útil', version: '1.0.0',
    tags: [], clis: ['claude', 'codex'], dir: 'skills/other-skill', files: ['SKILL.md'],
    installed: [],
  },
]

let invoke: ReturnType<typeof vi.fn>

beforeEach(() => {
  invoke = vi.fn(async (ch: string, args?: unknown) => {
    if (ch === 'skills:scan') return SKILLS
    if (ch === 'skills:uninstall') return SKILLS.filter((s) => s.id !== (args as { id: string }).id)
    if (ch === 'catalog:search') return { items: CATALOG_ITEMS, stale: false }
    if (ch === 'catalog:install') return { ok: true, skills: SKILLS }
    return undefined
  })
  ;(window as unknown as { term: unknown }).term = {
    invoke,
    onSkillsChanged: () => () => {},
  }
})

test('aba Instaladas lista skills com badges por CLI e warning', async () => {
  const screen = await render(<SkillsPanel onClose={() => {}} />)
  await expect.element(screen.getByTestId('skill-git-worktrees')).toBeVisible()
  await expect.element(screen.getByTestId('badge-git-worktrees-claude')).toBeVisible()
  await expect.element(screen.getByTestId('skill-legacy')).toBeVisible()
})

test('clicar numa skill mostra o detalhe e o botão remover só para user+managed', async () => {
  const screen = await render(<SkillsPanel onClose={() => {}} />)
  await screen.getByTestId('skill-git-worktrees').click()
  await expect.element(screen.getByTestId('remove-git-worktrees-claude')).toBeVisible()
  await expect.element(screen.getByTestId('enforcement-git-worktrees-claude')).toHaveTextContent('mecânico (hook)')

  await screen.getByTestId('skill-legacy').click()
  await expect.element(screen.getByTestId('skill-detail')).not.toContainHTML('remove-legacy-claude')
})

test('critério #6: painel mostra o nível de enforcement por CLI no seletor do catálogo', async () => {
  const screen = await render(<SkillsPanel onClose={() => {}} />)
  await screen.getByTestId('tab-catalog').click()
  await expect.element(screen.getByTestId('catalog-target-enforcement')).toHaveTextContent('mecânico (hook)')
  await screen.getByTestId('catalog-target-cli').selectOptions('codex')
  await expect.element(screen.getByTestId('catalog-target-enforcement')).toHaveTextContent('deploy-only')
})

test('botão remover chama skills:uninstall e atualiza a lista', async () => {
  const screen = await render(<SkillsPanel onClose={() => {}} />)
  await screen.getByTestId('skill-git-worktrees').click()
  await screen.getByTestId('remove-git-worktrees-claude').click()
  await vi.waitFor(() => {
    expect(invoke).toHaveBeenCalledWith('skills:uninstall', { id: 'git-worktrees', cli: 'claude' })
  })
})

test('aba Catálogo busca com debounce e mostra badge instalada', async () => {
  const screen = await render(<SkillsPanel onClose={() => {}} />)
  await screen.getByTestId('tab-catalog').click()
  await vi.waitFor(() => {
    expect(invoke).toHaveBeenCalledWith('catalog:search', { query: '' })
  })
  await expect.element(screen.getByTestId('catalog-item-git-worktrees')).toBeVisible()
  await expect.element(screen.getByTestId('installed-git-worktrees')).toBeVisible()
  await expect.element(screen.getByTestId('catalog-item-other-skill')).toBeVisible()

  invoke.mockClear()
  await screen.getByTestId('catalog-search-input').fill('worktree')
  await vi.waitFor(() => {
    expect(invoke).toHaveBeenCalledWith('catalog:search', { query: 'worktree' })
  }, { timeout: 1000 })
})

test('banner stale aparece quando catalog:search devolve stale:true', async () => {
  invoke = vi.fn(async (ch: string) => {
    if (ch === 'skills:scan') return []
    if (ch === 'catalog:search') return { items: [], stale: true }
    return undefined
  })
  ;(window as unknown as { term: unknown }).term = { invoke, onSkillsChanged: () => () => {} }
  const screen = await render(<SkillsPanel onClose={() => {}} />)
  await screen.getByTestId('tab-catalog').click()
  await expect.element(screen.getByTestId('catalog-stale-banner')).toBeVisible()
})

test('botão instalar chama catalog:install com o cli selecionado', async () => {
  const screen = await render(<SkillsPanel onClose={() => {}} />)
  await screen.getByTestId('tab-catalog').click()
  await expect.element(screen.getByTestId('catalog-item-other-skill')).toBeVisible()
  await screen.getByTestId('install-other-skill').click()
  await vi.waitFor(() => {
    expect(invoke).toHaveBeenCalledWith('catalog:install', { id: 'other-skill', cli: 'claude' })
  })
})
