import { render } from 'vitest-browser-react'
import { expect, test, vi, beforeEach } from 'vitest'
import { DiscussionView } from './DiscussionView'
import { useDiscussions } from '../store/discussionStore'
import type { Discussion } from '@shared/discussion/types'

function disc(status: Discussion['status']): Discussion {
  return {
    id: 'd1', topic: 'tabs vs spaces', templateKind: 'decision', orchestratorProfileId: 'claude',
    participants: [], autonomous: false, status, transcript: [], cards: [],
    createdAt: 1, updatedAt: 1, projectRoot: null,
  }
}

let invoke: ReturnType<typeof vi.fn>

function mockTerm(d: Discussion) {
  invoke = vi.fn(async (channel: string) => {
    if (channel === 'discussion:get') return d
    return undefined
  })
  ;(window as unknown as { term: unknown }).term = { invoke, onDiscussionEvent: () => () => {} }
  useDiscussions.setState({ active: d, list: [d] })
}

beforeEach(() => useDiscussions.setState({ active: null, list: [] }))

test('awaiting-approval → renderiza aprovar e abortar; aprovar chama discussion:approve', async () => {
  mockTerm(disc('awaiting-approval'))
  const screen = await render(<DiscussionView id="d1" />)
  await expect.element(screen.getByRole('button', { name: 'aprovar' })).toBeVisible()
  await expect.element(screen.getByRole('button', { name: 'abortar' })).toBeVisible()
  await screen.getByRole('button', { name: 'aprovar' }).click()
  expect(invoke.mock.calls.some((c) => c[0] === 'discussion:approve' && c[1].id === 'd1' && c[1].approve === true)).toBe(true)
})

test('awaiting-approval → abortar chama discussion:abort', async () => {
  mockTerm(disc('awaiting-approval'))
  const screen = await render(<DiscussionView id="d1" />)
  await screen.getByRole('button', { name: 'abortar' }).click()
  expect(invoke.mock.calls.some((c) => c[0] === 'discussion:abort' && c[1].id === 'd1')).toBe(true)
})

test('running → só abortar, sem aprovar', async () => {
  mockTerm(disc('running'))
  const screen = await render(<DiscussionView id="d1" />)
  await expect.element(screen.getByRole('button', { name: 'abortar' })).toBeVisible()
  expect(screen.container.textContent).not.toContain('aprovar')
})
