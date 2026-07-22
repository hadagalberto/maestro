import { render } from 'vitest-browser-react'
import { expect, test, vi, beforeEach } from 'vitest'
import { GlobalProfiles } from './GlobalProfiles'
import { useProject } from '../store/projectStore'
import type { ProfileEntry } from '@shared/ipc'

const emptyState = { currentProject: null, recentProjects: [], trusted: true, profiles: [], problems: [], hasMaestroFile: false, defaultProfile: null }
// perfil global rico: campos que o Profile resolvido perde (env/discuss/autoRestart)
const rawGlobals: Record<string, ProfileEntry> = {
  claude: { command: 'claude', env: { A: '1' }, discuss: { argsTemplate: ['-p', '{{prompt}}'] }, autoRestart: true },
  off: { command: 'x', disabled: true },
}
let invoke: ReturnType<typeof vi.fn>

beforeEach(() => {
  invoke = vi.fn(async (channel: string) => {
    if (channel === 'profiles:getGlobal') return { ...rawGlobals }
    return emptyState
  })
  ;(window as unknown as { term: unknown }).term = { invoke }
  useProject.setState(emptyState as never)
})

test('marcar yolo → profiles:setGlobal com yolo:true', async () => {
  const screen = await render(<GlobalProfiles onClose={() => {}} />)
  await screen.getByPlaceholder('id').fill('myc')
  await screen.getByPlaceholder('command').fill('claude-bin')
  await screen.getByRole('checkbox').click()
  await screen.getByRole('button', { name: 'add' }).click()
  const call = invoke.mock.calls.find((c) => c[0] === 'profiles:setGlobal')
  expect(call).toBeTruthy()
  expect(call![1].profiles.myc.yolo).toBe(true)
})

test('adicionar perfil preserva env/discuss/autoRestart e perfis disabled dos existentes', async () => {
  const screen = await render(<GlobalProfiles onClose={() => {}} />)
  // o perfil disabled aparece na lista (não vem do merge filtrado)
  await expect.element(screen.getByText('(desabilitado)')).toBeVisible()
  await screen.getByPlaceholder('id').fill('gemini')
  await screen.getByPlaceholder('command').fill('gemini')
  await screen.getByRole('button', { name: 'add' }).click()
  const call = invoke.mock.calls.find((c) => c[0] === 'profiles:setGlobal')
  expect(call).toBeTruthy()
  const sent = call![1].profiles as Record<string, ProfileEntry>
  expect(sent.gemini).toMatchObject({ command: 'gemini' })
  expect(sent.claude).toEqual(rawGlobals.claude)          // env + discuss + autoRestart intactos
  expect(sent.off).toEqual(rawGlobals.off)                // disabled não é destruído
})

test('remover um perfil preserva os demais na íntegra', async () => {
  const screen = await render(<GlobalProfiles onClose={() => {}} />)
  await expect.element(screen.getByText('(claude)')).toBeVisible()
  await screen.getByRole('button', { name: 'remover' }).first().click()
  const call = invoke.mock.calls.find((c) => c[0] === 'profiles:setGlobal')
  expect(call).toBeTruthy()
  const sent = call![1].profiles as Record<string, ProfileEntry>
  expect(Object.keys(sent)).toEqual(['off'])
  expect(sent.off).toEqual(rawGlobals.off)
})
