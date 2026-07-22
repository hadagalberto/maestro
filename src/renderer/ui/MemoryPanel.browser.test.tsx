import { render } from 'vitest-browser-react'
import { expect, test, vi, beforeEach } from 'vitest'
import { MemoryPanel } from './MemoryPanel'
import { useMemory } from '../store/memoryStore'

const initialFacts = [
  { id: 'f1', text: 'deploy é via Coolify', tags: ['deploy'], author: 'agent', ts: 2000 },
  { id: 'f2', text: 'a API X exige o header Y', tags: ['api'], author: 'user', ts: 1000 },
]

function mockTerm(facts = initialFacts) {
  ;(window as any).term = {
    invoke: vi.fn().mockImplementation((ch: string, args: any) => {
      if (ch === 'memory:list') return Promise.resolve(facts)
      if (ch === 'memory:write') return Promise.resolve([...facts, { id: 'new', text: args.text, tags: args.tags ?? [], author: 'user', ts: 3000 }])
      if (ch === 'memory:delete') return Promise.resolve(facts.filter((f) => f.id !== args.id))
      return Promise.resolve([])
    }),
  }
}

beforeEach(() => {
  mockTerm()
  useMemory.setState({ facts: [], filter: '' })
})

test('renderiza fatos do memory:list', async () => {
  const screen = await render(<MemoryPanel onClose={() => {}} />)
  await expect.element(screen.getByText('deploy é via Coolify')).toBeVisible()
  await expect.element(screen.getByText('a API X exige o header Y')).toBeVisible()
})

test('estado vazio quando não há fatos', async () => {
  mockTerm([])
  const screen = await render(<MemoryPanel onClose={() => {}} />)
  await expect.element(screen.getByText('nenhum fato gravado — agentes gravam com memory_write')).toBeVisible()
})

test('+ fato invoca memory:write com tags parseadas', async () => {
  const screen = await render(<MemoryPanel onClose={() => {}} />)
  await expect.element(screen.getByText('deploy é via Coolify')).toBeVisible()
  await screen.getByPlaceholder('+ fato').fill('novo aprendizado')
  await screen.getByPlaceholder('tags (a, b, sempre)').fill('a, b')
  await screen.getByRole('button', { name: 'add' }).click()
  expect(window.term.invoke).toHaveBeenCalledWith('memory:write', { text: 'novo aprendizado', tags: ['a', 'b'] })
})

test('× invoca memory:delete', async () => {
  const screen = await render(<MemoryPanel onClose={() => {}} />)
  await expect.element(screen.getByText('deploy é via Coolify')).toBeVisible()
  await screen.getByText('×').first().click()
  expect(window.term.invoke).toHaveBeenCalledWith('memory:delete', { id: 'f1' })
})

test('filtro client-side esconde fatos que não casam', async () => {
  const screen = await render(<MemoryPanel onClose={() => {}} />)
  await expect.element(screen.getByText('deploy é via Coolify')).toBeVisible()
  await screen.getByPlaceholder('filtrar por texto ou tag…').fill('coolify')
  await expect.element(screen.getByText('deploy é via Coolify')).toBeVisible()
  await expect.element(screen.getByText('a API X exige o header Y')).not.toBeInTheDocument()
})
