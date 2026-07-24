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

// Packs §item 2 — agent/hook instalados aparecem via catalog:search (installed resolvido por
// installedClisForCatalogItem, ver installByType.ts), não pelo SkillScanner.
let catalogItems: CatalogSearchResult[]
const baseAgent: CatalogSearchResult = {
  id: 'mst-backend', name: 'Backend', description: 'agente backend', version: '1.0.0',
  tags: [], clis: ['claude'], dir: 'agents/mst-backend', files: ['agent.md'],
  type: 'agent', installed: ['claude'],
}
const baseHook: CatalogSearchResult = {
  id: 'mst-handoff-reminder', name: 'Handoff Reminder', description: 'hook Stop', version: '1.0.0',
  tags: [], clis: ['claude'], dir: 'hooks/mst-handoff-reminder', files: ['hook.json'],
  type: 'hook', installed: ['claude'],
}
// receita instalada não pertence a nenhum CLI específico (RecipesStore é único por id) —
// `installed` reflete todos os clis selecionados no marketplace, não uma instalação por CLI.
const baseRecipe: CatalogSearchResult = {
  id: 'mst-onboarding-flow', name: 'Onboarding Flow', description: 'receita de onboarding', version: '1.0.0',
  tags: [], clis: ['claude', 'codex', 'gemini'], dir: 'recipes/mst-onboarding-flow', files: ['recipe.json'],
  type: 'recipe', installed: ['claude', 'codex', 'gemini'],
}

let invoke: ReturnType<typeof vi.fn>

beforeEach(() => {
  catalogItems = [baseAgent, baseHook]
  invoke = vi.fn(async (ch: string, args?: unknown) => {
    if (ch === 'skills:scan') return SKILLS
    if (ch === 'skills:uninstall') return SKILLS.filter((s) => s.id !== (args as { id: string }).id)
    if (ch === 'catalog:search') return { items: catalogItems, stale: false }
    if (ch === 'catalog:uninstall') {
      const a = args as { id: string; type: string; cli: string }
      catalogItems = catalogItems.map((it) =>
        it.id === a.id
          // recipe ignora `cli` de fato (installByType.ts: uninstallRecipeItem só usa o id,
          // RecipesStore é único por receita) — remove todos os clis de uma vez.
          ? { ...it, installed: a.type === 'recipe' ? [] : it.installed.filter((c) => c !== a.cli) }
          : it,
      )
      return { ok: true }
    }
    return undefined
  })
  ;(window as unknown as { term: unknown }).term = {
    invoke,
    onSkillsChanged: () => () => {},
  }
})

test('lista skills instaladas com badges por CLI e warning', async () => {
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

test('botão remover chama skills:uninstall e atualiza a lista', async () => {
  const screen = await render(<SkillsPanel onClose={() => {}} />)
  await screen.getByTestId('skill-git-worktrees').click()
  await screen.getByTestId('remove-git-worktrees-claude').click()
  await vi.waitFor(() => {
    expect(invoke).toHaveBeenCalledWith('skills:uninstall', { id: 'git-worktrees', cli: 'claude' })
  })
})

test('painel não tem nenhum fluxo de descoberta/instalação — isso mudou pro Marketplace', async () => {
  const screen = await render(<SkillsPanel onClose={() => {}} />)
  const panel = screen.getByTestId('skills-panel')
  await expect.element(panel).not.toContainHTML('data-testid="install-')
  await expect.element(panel).not.toContainHTML('catalog-search-input')
})

test('lista agentes/hooks instalados vindos do catálogo, com badge de tipo', async () => {
  const screen = await render(<SkillsPanel onClose={() => {}} />)
  await expect.element(screen.getByTestId('catalog-installed-mst-backend')).toHaveTextContent('Backend')
  await expect.element(screen.getByTestId('catalog-installed-mst-handoff-reminder')).toHaveTextContent('Handoff Reminder')
})

test('remover agente instalado chama catalog:uninstall direto (sem confirmação)', async () => {
  const screen = await render(<SkillsPanel onClose={() => {}} />)
  await screen.getByTestId('catalog-remove-mst-backend-claude').click()
  await vi.waitFor(() => {
    expect(invoke).toHaveBeenCalledWith('catalog:uninstall', { id: 'mst-backend', type: 'agent', cli: 'claude' })
  })
  await expect.element(screen.getByTestId('catalog-installed-mst-backend')).not.toBeInTheDocument()
})

test('remover hook instalado exige confirmação antes de chamar catalog:uninstall', async () => {
  const screen = await render(<SkillsPanel onClose={() => {}} />)
  const removeBtn = screen.getByTestId('catalog-remove-mst-handoff-reminder-claude')
  await removeBtn.click()
  await expect.element(removeBtn).toHaveTextContent('confirmar remoção')
  expect(invoke).not.toHaveBeenCalledWith('catalog:uninstall', expect.anything())

  await removeBtn.click()
  await vi.waitFor(() => {
    expect(invoke).toHaveBeenCalledWith('catalog:uninstall', { id: 'mst-handoff-reminder', type: 'hook', cli: 'claude' })
  })
  await expect.element(screen.getByTestId('catalog-installed-mst-handoff-reminder')).not.toBeInTheDocument()
})

test('cancelar a confirmação de remoção de hook não chama catalog:uninstall', async () => {
  const screen = await render(<SkillsPanel onClose={() => {}} />)
  await screen.getByTestId('catalog-remove-mst-handoff-reminder-claude').click()
  await screen.getByTestId('catalog-cancel-mst-handoff-reminder-claude').click()
  await expect.element(screen.getByTestId('catalog-installed-mst-handoff-reminder')).toBeVisible()
  expect(invoke).not.toHaveBeenCalledWith('catalog:uninstall', expect.anything())
})

test('receita instalada mostra 1 único botão remover (não 1 por CLI, que seriam no-ops)', async () => {
  catalogItems = [baseAgent, baseHook, baseRecipe]
  const screen = await render(<SkillsPanel onClose={() => {}} />)
  const row = screen.getByTestId('catalog-installed-mst-onboarding-flow')
  await expect.element(row).toHaveTextContent('Onboarding Flow')
  await expect.element(row).toHaveTextContent('Maestro')
  // nem um botão por CLI (claude/codex/gemini) — só o único data-testid sem sufixo de cli.
  await expect.element(screen.getByTestId('catalog-remove-mst-onboarding-flow')).toBeVisible()
  expect(row.query()?.querySelectorAll('button').length).toBe(1)

  await screen.getByTestId('catalog-remove-mst-onboarding-flow').click()
  await vi.waitFor(() => {
    expect(invoke).toHaveBeenCalledWith('catalog:uninstall', { id: 'mst-onboarding-flow', type: 'recipe', cli: 'claude' })
  })
  await expect.element(screen.getByTestId('catalog-installed-mst-onboarding-flow')).not.toBeInTheDocument()
})
