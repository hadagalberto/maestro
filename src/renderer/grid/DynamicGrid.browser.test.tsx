import { render } from 'vitest-browser-react'
import { expect, test, vi, beforeEach } from 'vitest'

vi.mock('../term/TerminalPane', () => ({ TerminalPane: ({ pane }: { pane: { id: string } }) => <div data-testid="term" data-pane={pane.id} /> }))

import { DynamicGrid } from './DynamicGrid'
import { useGrid } from '../store/gridStore'

const mk = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `p${i}`, name: `Pane ${i}`, command: 'bash', cwd: '.' }))

beforeEach(() => {
  ;(window as unknown as { term: unknown }).term = { invoke: vi.fn().mockResolvedValue(undefined) }
  useGrid.setState({ panes: mk(5), activePaneId: 'p0', exited: {}, status: {}, maximizedId: null })
})

const gridEl = () => document.querySelector('div.grid') as HTMLElement

test('5 panes → 3 colunas e 5 frames montados', async () => {
  await render(<DynamicGrid />)
  await vi.waitFor(() => expect(gridEl()).toBeTruthy())
  expect(gridEl().style.gridTemplateColumns).toContain('repeat(3,')
  expect(document.querySelectorAll('[data-testid="term"]').length).toBe(5)
})

test('maximizedId → 1 coluna, 1 visível, 4 hidden mas montados', async () => {
  useGrid.setState({ maximizedId: 'p2' })
  await render(<DynamicGrid />)
  await vi.waitFor(() => expect(gridEl()).toBeTruthy())
  expect(gridEl().style.gridTemplateColumns).toBe('1fr')
  // todos os 5 seguem montados (listeners de pty:data vivos)
  expect(document.querySelectorAll('[data-testid="term"]').length).toBe(5)
  // 4 frames com a classe hidden, 1 visível
  const frames = gridEl().children
  const hidden = Array.from(frames).filter((f) => (f as HTMLElement).classList.contains('hidden'))
  expect(hidden.length).toBe(4)
})

test('dragstart/dragover/drop reordena o array', async () => {
  await render(<DynamicGrid />)
  await vi.waitFor(() => expect(gridEl()).toBeTruthy())
  const headers = document.querySelectorAll('[draggable="true"]')
  expect(headers.length).toBe(5)
  const from = headers[0] as HTMLElement // p0
  const to = headers[2] as HTMLElement   // p2
  const dt = new DataTransfer()
  from.dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer: dt }))
  to.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: dt }))
  to.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }))
  // p0 removido → p2 fica no índice 1; p0 é reinserido nesse índice (antes de p2)
  await vi.waitFor(() => expect(useGrid.getState().panes.map((p) => p.id)).toEqual(['p1', 'p0', 'p2', 'p3', 'p4']))
})
