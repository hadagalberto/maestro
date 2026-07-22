import { describe, it, expect, beforeEach } from 'vitest'
import { useGrid, escalateLayout } from './gridStore'

beforeEach(() => useGrid.setState({ activeLayout: 'two', panes: [], activePaneId: null }))

describe('gridStore', () => {
  it('adiciona pane e marca como ativo', () => {
    useGrid.getState().addPane({ id: 't1', name: 'A', command: 'bash', cwd: '/tmp' })
    expect(useGrid.getState().panes).toHaveLength(1)
    expect(useGrid.getState().activePaneId).toBe('t1')
  })
  it('remove pane', () => {
    useGrid.getState().addPane({ id: 't1', name: 'A', command: 'bash', cwd: '/tmp' })
    useGrid.getState().removePane('t1')
    expect(useGrid.getState().panes).toHaveLength(0)
  })
  it('troca layout', () => {
    useGrid.getState().setLayout('quad')
    expect(useGrid.getState().activeLayout).toBe('quad')
  })
  it('addPane escala o layout two→three→quad conforme a contagem', () => {
    const add = (id: string) => useGrid.getState().addPane({ id, name: id, command: 'bash', cwd: '/tmp' })
    add('t1'); add('t2')
    expect(useGrid.getState().activeLayout).toBe('two')      // cabe: não escala
    add('t3')
    expect(useGrid.getState().activeLayout).toBe('three')
    add('t4')
    expect(useGrid.getState().activeLayout).toBe('quad')
    add('t5')
    expect(useGrid.getState().activeLayout).toBe('quad')     // teto até F1
  })
  it('addPane não escala quando o layout atual já comporta', () => {
    useGrid.setState({ activeLayout: 'quad', panes: [], activePaneId: null })
    useGrid.getState().addPane({ id: 't1', name: 'A', command: 'bash', cwd: '/tmp' })
    expect(useGrid.getState().activeLayout).toBe('quad')
  })
  it('escalateLayout puro: escala sem reduzir', () => {
    expect(escalateLayout('two', 2)).toBe('two')
    expect(escalateLayout('two', 3)).toBe('three')
    expect(escalateLayout('two', 4)).toBe('quad')
    expect(escalateLayout('two', 7)).toBe('quad')
    expect(escalateLayout('quad', 1)).toBe('quad')   // nunca reduz
    expect(escalateLayout('three', 2)).toBe('three')
  })
  it('removePaneTree remove descendentes', () => {
    useGrid.setState({ activeLayout: 'two', activePaneId: null, panes: [
      { id: 'a', name: 'a', command: 'x', cwd: '.' },
      { id: 'b', name: 'b', command: 'x', cwd: '.', parentId: 'a' },
      { id: 'c', name: 'c', command: 'x', cwd: '.', parentId: 'b' },
      { id: 'z', name: 'z', command: 'x', cwd: '.' },
    ] })
    const removed = useGrid.getState().removePaneTree('a')
    expect(removed.sort()).toEqual(['a', 'b', 'c'])
    expect(useGrid.getState().panes.map((p) => p.id)).toEqual(['z'])
  })
})
