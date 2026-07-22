import { describe, it, expect, beforeEach } from 'vitest'
import { useGrid } from './gridStore'

const pane = (id: string, extra: Record<string, unknown> = {}) => ({ id, name: id, command: 'bash', cwd: '/tmp', ...extra })

beforeEach(() => useGrid.setState({ panes: [], activePaneId: null, exited: {}, status: {}, maximizedId: null }))

describe('gridStore', () => {
  it('adiciona pane e marca como ativo', () => {
    useGrid.getState().addPane(pane('t1'))
    expect(useGrid.getState().panes).toHaveLength(1)
    expect(useGrid.getState().activePaneId).toBe('t1')
  })
  it('addPane com id existente substitui em vez de duplicar (re-hidratação idempotente)', () => {
    useGrid.getState().addPane(pane('t1'))
    useGrid.getState().addPane(pane('t2'))
    useGrid.getState().addPane(pane('t1', { name: 'renomeado' }))
    const st = useGrid.getState()
    expect(st.panes).toHaveLength(2)
    expect(st.panes.map((p) => p.id)).toEqual(['t1', 't2'])
    expect(st.panes[0].name).toBe('renomeado')
    expect(st.activePaneId).toBe('t1')
  })
  it('setResumeId grava e é idempotente (não recria array se igual)', () => {
    useGrid.getState().addPane(pane('t1'))
    useGrid.getState().setResumeId('t1', 'sess-1')
    expect(useGrid.getState().panes[0].resumeId).toBe('sess-1')
    const ref = useGrid.getState().panes
    useGrid.getState().setResumeId('t1', 'sess-1') // igual → sem mudança
    expect(useGrid.getState().panes).toBe(ref)
    useGrid.getState().setResumeId('nao-existe', 'x') // no-op
    expect(useGrid.getState().panes).toBe(ref)
  })
  it('remove pane', () => {
    useGrid.getState().addPane(pane('t1'))
    useGrid.getState().removePane('t1')
    expect(useGrid.getState().panes).toHaveLength(0)
  })
  it('removePaneTree remove descendentes', () => {
    useGrid.setState({ activePaneId: null, panes: [
      pane('a'),
      pane('b', { parentId: 'a' }),
      pane('c', { parentId: 'b' }),
      pane('z'),
    ] })
    const removed = useGrid.getState().removePaneTree('a')
    expect(removed.sort()).toEqual(['a', 'b', 'c'])
    expect(useGrid.getState().panes.map((p) => p.id)).toEqual(['z'])
  })

  describe('setStatus + limpeza', () => {
    it('setStatus grava por pane', () => {
      useGrid.getState().setStatus('t1', 'working')
      expect(useGrid.getState().status['t1']).toBe('working')
    })
    it('removePane limpa status[id] e maximizedId', () => {
      useGrid.setState({ panes: [pane('t1')], status: { t1: 'working' }, maximizedId: 't1' })
      useGrid.getState().removePane('t1')
      expect(useGrid.getState().status['t1']).toBeUndefined()
      expect(useGrid.getState().maximizedId).toBeNull()
    })
    it('removePaneTree limpa status e maximizedId dos removidos', () => {
      useGrid.setState({
        panes: [pane('a'), pane('b', { parentId: 'a' }), pane('z')],
        status: { a: 'working', b: 'idle', z: 'done' },
        maximizedId: 'b',
      })
      useGrid.getState().removePaneTree('a')
      expect(useGrid.getState().status).toEqual({ z: 'done' })
      expect(useGrid.getState().maximizedId).toBeNull()
    })
  })

  describe('movePane', () => {
    beforeEach(() => useGrid.setState({ panes: [pane('a'), pane('b'), pane('c'), pane('d')] }))
    const ids = () => useGrid.getState().panes.map((p) => p.id)
    it('meio → início', () => {
      useGrid.getState().movePane('c', 'a')
      expect(ids()).toEqual(['c', 'a', 'b', 'd'])
    })
    it('início → posição do último (A cai onde D estava)', () => {
      useGrid.getState().movePane('a', 'd')
      expect(ids()).toEqual(['b', 'c', 'a', 'd'])
    })
    it('id inexistente é no-op', () => {
      useGrid.getState().movePane('a', 'zzz')
      expect(ids()).toEqual(['a', 'b', 'c', 'd'])
      useGrid.getState().movePane('zzz', 'a')
      expect(ids()).toEqual(['a', 'b', 'c', 'd'])
    })
    it('mover sobre si mesmo é no-op', () => {
      useGrid.getState().movePane('b', 'b')
      expect(ids()).toEqual(['a', 'b', 'c', 'd'])
    })
  })

  describe('toggleMaximize', () => {
    it('liga, desliga (mesmo id), troca (id diferente)', () => {
      useGrid.getState().toggleMaximize('t1')
      expect(useGrid.getState().maximizedId).toBe('t1')
      useGrid.getState().toggleMaximize('t1')
      expect(useGrid.getState().maximizedId).toBeNull()
      useGrid.getState().toggleMaximize('t1')
      useGrid.getState().toggleMaximize('t2')
      expect(useGrid.getState().maximizedId).toBe('t2')
    })
  })

  describe('setHibernated', () => {
    it('muta hibernated e gera novo array (referência diferente)', () => {
      useGrid.setState({ panes: [pane('t1'), pane('t2')] })
      const before = useGrid.getState().panes
      useGrid.getState().setHibernated('t1', true)
      const after = useGrid.getState().panes
      expect(after).not.toBe(before)
      expect(after.find((p) => p.id === 't1')?.hibernated).toBe(true)
      expect(after.find((p) => p.id === 't2')?.hibernated).toBeUndefined()
      useGrid.getState().setHibernated('t1', false)
      expect(useGrid.getState().panes.find((p) => p.id === 't1')?.hibernated).toBe(false)
    })
  })
})
