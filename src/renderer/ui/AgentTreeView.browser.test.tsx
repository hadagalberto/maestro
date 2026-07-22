import { render } from 'vitest-browser-react'
import { expect, test, beforeEach, vi } from 'vitest'
import { AgentTreeView } from './AgentTreeView'
import { useGrid } from '../store/gridStore'
import { statusColor } from '../state/paneLifecycle'

beforeEach(() => useGrid.setState({
  activePaneId: null, exited: { c1: 0 }, status: { p1: 'working' }, maximizedId: null,
  panes: [
    { id: 'p1', name: 'Parent', command: 'claude', cwd: '.' },
    { id: 'c1', name: 'Child', command: 'codex', cwd: '.', parentId: 'p1' },
  ],
}))

test('mostra pai e filho (indentado) + status', async () => {
  const screen = await render(<AgentTreeView />)
  await expect.element(screen.getByText('Parent')).toBeVisible()
  await expect.element(screen.getByText('Child')).toBeVisible()
})

test('dot usa a paleta de status: working no pai, done (exit 0) no filho', async () => {
  // Tailwind não carrega no browser test → dots com 0px; asserta estilo no DOM.
  await render(<AgentTreeView />)
  const toRgb = (hex: string) => {
    const n = parseInt(hex.slice(1), 16)
    return `rgb(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255})`
  }
  await vi.waitFor(() => {
    const parentDot = document.querySelector('[title="trabalhando"]') as HTMLElement | null
    const childDot = document.querySelector('[title="concluído"]') as HTMLElement | null
    expect(parentDot).toBeTruthy()
    expect(childDot).toBeTruthy()
    expect(parentDot!.style.background).toBe(toRgb(statusColor('working')))
    expect(childDot!.style.background).toBe(toRgb(statusColor('done')))
  })
})
