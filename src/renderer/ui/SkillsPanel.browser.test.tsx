import { render } from 'vitest-browser-react'
import { expect, test, vi, beforeEach } from 'vitest'
import { SkillsPanel } from './SkillsPanel'
import type { SkillInfo } from '@shared/ipc'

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

let invoke: ReturnType<typeof vi.fn>

beforeEach(() => {
  invoke = vi.fn(async (ch: string, args?: unknown) => {
    if (ch === 'skills:scan') return SKILLS
    if (ch === 'skills:uninstall') return SKILLS.filter((s) => s.id !== (args as { id: string }).id)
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
