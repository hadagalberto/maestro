// F8 (Harness automático) — tela "Harness por tipo de task". Os casos de tier/skills/gates/
// reset vieram do SettingsPanel.browser.test.tsx (a seção foi movida inteira para cá); os de
// CLI, modelo e modelTiers são novos.
import { render } from 'vitest-browser-react'
import { expect, test, vi, beforeEach } from 'vitest'
import { TaskHarnessPanel } from './TaskHarnessPanel'
import { useSettings } from '../store/settingsStore'
import { DEFAULT_CONFIG } from '@shared/types'

let invoke: ReturnType<typeof vi.fn>

beforeEach(() => {
  invoke = vi.fn().mockResolvedValue(undefined)
  ;(window as unknown as { term: unknown }).term = { invoke }
  useSettings.setState({ settings: { ...DEFAULT_CONFIG.settings } })
})

const settingsOf = () => invoke.mock.calls.find((c) => c[0] === 'config:set')![1].patch.settings

test('harnessEnabled vem desmarcado por padrão e classificador em heurística', async () => {
  const screen = await render(<TaskHarnessPanel onClose={() => {}} />)
  await expect.element(screen.getByLabelText('harnessEnabled')).not.toBeChecked()
  await expect.element(screen.getByLabelText('harnessClassifier')).toHaveValue('heuristica')
})

test('marcar harnessEnabled + trocar classificador envia autoHarness no patch', async () => {
  const screen = await render(<TaskHarnessPanel onClose={() => {}} />)
  await screen.getByLabelText('harnessEnabled').click()
  await screen.getByLabelText('harnessClassifier').selectOptions('llm')
  await screen.getByRole('button', { name: 'salvar' }).click()
  expect(settingsOf().autoHarness).toEqual({ enabled: true, classifier: 'llm' })
})

test('mostra um card por tipo com os defaults builtin', async () => {
  const screen = await render(<TaskHarnessPanel onClose={() => {}} />)
  await expect.element(screen.getByTestId('harness-cards')).toBeVisible()
  await expect.element(screen.getByTestId('harness-card-fix')).toBeVisible()
  await expect.element(screen.getByLabelText('harness-tier-fix')).toHaveValue('medio')
  await expect.element(screen.getByLabelText('harness-tier-docs')).toHaveValue('barato')
  await expect.element(screen.getByLabelText('harness-skills-docs')).toHaveValue('readme-updater, changelog-writer, pr-description-helper')
})

test('CLI vem vazio (= usa o do agente) e salvar o CLI escolhido vai no harnessOverride', async () => {
  const screen = await render(<TaskHarnessPanel onClose={() => {}} />)
  await expect.element(screen.getByLabelText('harness-cli-design')).toHaveValue('')
  await screen.getByLabelText('harness-cli-design').selectOptions('codex')
  await screen.getByRole('button', { name: 'salvar' }).click()
  expect(settingsOf().harnessOverride.design.cli).toBe('codex')
})

test('modelo por tipo vai no patch e o card mostra o que o spawn vai usar', async () => {
  const screen = await render(<TaskHarnessPanel onClose={() => {}} />)
  await screen.getByLabelText('harness-cli-review').selectOptions('claude')
  await screen.getByLabelText('harness-model-review').fill('opus')
  await expect.element(screen.getByTestId('harness-resolved-review')).toHaveTextContent('claude')
  await expect.element(screen.getByTestId('harness-resolved-review')).toHaveTextContent('opus')
  await screen.getByRole('button', { name: 'salvar' }).click()
  expect(settingsOf().harnessOverride.review).toMatchObject({ cli: 'claude', model: 'opus' })
})

test('editar tier de um tipo e salvar envia harnessOverride no patch', async () => {
  const screen = await render(<TaskHarnessPanel onClose={() => {}} />)
  await screen.getByLabelText('harness-tier-docs').selectOptions('forte')
  await screen.getByRole('button', { name: 'salvar' }).click()
  expect(settingsOf().harnessOverride).toEqual({ docs: { tier: 'forte' } })
})

test('editar skills (csv) de um tipo reflete no patch', async () => {
  const screen = await render(<TaskHarnessPanel onClose={() => {}} />)
  await screen.getByLabelText('harness-skills-fix').fill('minha-skill, outra-skill')
  await screen.getByRole('button', { name: 'salvar' }).click()
  expect(settingsOf().harnessOverride).toEqual({ fix: { skills: ['minha-skill', 'outra-skill'] } })
})

test('editar gates (csv de labels) gera RecipeGate com id derivado', async () => {
  const screen = await render(<TaskHarnessPanel onClose={() => {}} />)
  await screen.getByLabelText('harness-gates-ops').fill('Aprovar antes de subir')
  await screen.getByRole('button', { name: 'salvar' }).click()
  expect(settingsOf().harnessOverride).toEqual({
    ops: { gates: [{ id: 'ops-aprovar-antes-de-subir', label: 'Aprovar antes de subir' }] },
  })
})

test('restaurar padrão por card volta aquele tipo ao builtin, sem afetar os outros', async () => {
  const screen = await render(<TaskHarnessPanel onClose={() => {}} />)
  await screen.getByLabelText('harness-tier-fix').selectOptions('forte')
  await screen.getByLabelText('harness-tier-docs').selectOptions('forte')
  await screen.getByTestId('harness-reset-fix').click()
  await expect.element(screen.getByLabelText('harness-tier-fix')).toHaveValue('medio')
  await expect.element(screen.getByLabelText('harness-tier-docs')).toHaveValue('forte')
})

test('restaurar tudo limpa o override inteiro', async () => {
  const screen = await render(<TaskHarnessPanel onClose={() => {}} />)
  await screen.getByLabelText('harness-cli-fix').selectOptions('codex')
  await screen.getByLabelText('harness-tier-docs').selectOptions('forte')
  await screen.getByTestId('harness-reset-all').click()
  await expect.element(screen.getByLabelText('harness-cli-fix')).toHaveValue('')
  await expect.element(screen.getByLabelText('harness-tier-docs')).toHaveValue('barato')
})

test('parte do harnessOverride já persistido em settings', async () => {
  useSettings.setState({
    settings: { ...DEFAULT_CONFIG.settings, harnessOverride: { review: { tier: 'medio', cli: 'gemini' } } },
  })
  const screen = await render(<TaskHarnessPanel onClose={() => {}} />)
  await expect.element(screen.getByLabelText('harness-tier-review')).toHaveValue('medio')
  await expect.element(screen.getByLabelText('harness-cli-review')).toHaveValue('gemini')
})

// --- modelTiers (tier → id de modelo concreto, por CLI) ---

test('grade de modelos por tier parte do settings e salva o que foi editado', async () => {
  useSettings.setState({
    settings: { ...DEFAULT_CONFIG.settings, modelTiers: { claude: { forte: 'opus' } } },
  })
  const screen = await render(<TaskHarnessPanel onClose={() => {}} />)
  await expect.element(screen.getByLabelText('modeltier-claude-forte')).toHaveValue('opus')
  await screen.getByLabelText('modeltier-claude-barato').fill('haiku')
  await screen.getByRole('button', { name: 'salvar' }).click()
  expect(settingsOf().modelTiers.claude).toEqual({ forte: 'opus', barato: 'haiku' })
})

test('limpar a célula remove o tier (volta ao default do CLI)', async () => {
  useSettings.setState({
    settings: { ...DEFAULT_CONFIG.settings, modelTiers: { codex: { medio: 'gpt-5.1' } } },
  })
  const screen = await render(<TaskHarnessPanel onClose={() => {}} />)
  await screen.getByLabelText('modeltier-codex-medio').fill('')
  await screen.getByRole('button', { name: 'salvar' }).click()
  expect(settingsOf().modelTiers.codex).toBeUndefined()
})

test('tier resolve o modelo pela coluna do CLI fixado no tipo', async () => {
  useSettings.setState({
    settings: { ...DEFAULT_CONFIG.settings, modelTiers: { codex: { forte: 'gpt-5.1-codex' } } },
  })
  const screen = await render(<TaskHarnessPanel onClose={() => {}} />)
  // feature é tier forte no builtin
  await screen.getByLabelText('harness-cli-feature').selectOptions('codex')
  await expect.element(screen.getByTestId('harness-resolved-feature')).toHaveTextContent('gpt-5.1-codex')
})
