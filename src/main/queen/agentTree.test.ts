import { describe, it, expect, vi } from 'vitest'
import { AgentTree, type AgentNode } from './agentTree'

const open = (t: AgentTree, id: string, parentId?: string) => t.open({ id, name: id, command: 'x', parentId })
const node = (id: string, over: Partial<AgentNode> = {}): AgentNode => ({ id, name: id, command: 'x', status: 'running', createdAt: 1, ...over })
const fakePersist = (initial: AgentNode[] = []) => ({ loadAgents: vi.fn(() => initial), saveAgents: vi.fn() })

describe('AgentTree', () => {
  it('tree() monta raízes e filhos', () => {
    const t = new AgentTree(() => 1)
    open(t, 'root'); open(t, 'child', 'root'); open(t, 'gchild', 'child')
    const tree = t.tree()
    expect(tree).toHaveLength(1)
    expect(tree[0].id).toBe('root')
    expect(tree[0].children[0].id).toBe('child')
    expect(tree[0].children[0].children[0].id).toBe('gchild')
  })
  it('pai ausente -> nó vira raiz', () => {
    const t = new AgentTree(() => 1)
    open(t, 'orphan', 'missing')
    expect(t.tree().map((n) => n.id)).toContain('orphan')
  })
  it('markExited marca status + devolve parentId', () => {
    const t = new AgentTree(() => 1)
    open(t, 'root'); open(t, 'child', 'root')
    const r = t.markExited('child', 0)
    expect(r).toEqual({ parentId: 'root' })
    expect(t.get('child')!.status).toBe('exited')
    expect(t.get('child')!.exitCode).toBe(0)
  })
  it('markExited em id inexistente -> null', () => {
    expect(new AgentTree(() => 1).markExited('nope', 1)).toBeNull()
  })
  it('awaitExit resolve já-exited', async () => {
    const t = new AgentTree(() => 1); open(t, 'a'); t.markExited('a', 7)
    await expect(t.awaitExit('a', 1000)).resolves.toEqual({ exitCode: 7 })
  })
  it('awaitExit resolve no exit posterior', async () => {
    const t = new AgentTree(() => 1); open(t, 'a')
    const p = t.awaitExit('a', 1000)
    t.markExited('a', 3)
    await expect(p).resolves.toEqual({ exitCode: 3 })
  })
  it('awaitExit timeout', async () => {
    const t = new AgentTree(() => 1); open(t, 'a')
    await expect(t.awaitExit('a', 10)).resolves.toBe('timeout')
  })
  it('awaitExit id inexistente -> gone', async () => {
    await expect(new AgentTree(() => 1).awaitExit('nope', 10)).resolves.toBe('gone')
  })
  it('close remove o nó', () => {
    const t = new AgentTree(() => 1); open(t, 'a'); t.close('a')
    expect(t.get('a')).toBeUndefined()
  })
  it('persist: load converte running→exited e preserva exited', () => {
    const p = fakePersist([node('vivo', { status: 'running' }), node('morto', { status: 'exited', exitCode: 3 })])
    const t = new AgentTree(() => 1, p)
    expect(t.get('vivo')!.status).toBe('exited')
    expect(t.get('vivo')!.exitCode).toBeUndefined()
    expect(t.get('morto')).toMatchObject({ status: 'exited', exitCode: 3 })
  })
  it('persist: open/markExited/close flusham', () => {
    const p = fakePersist()
    const t = new AgentTree(() => 1, p)
    open(t, 'a')
    expect(p.saveAgents).toHaveBeenCalledTimes(1)
    t.markExited('a', 0)
    expect(p.saveAgents).toHaveBeenCalledTimes(2)
    expect((p.saveAgents.mock.calls.at(-1)![0] as AgentNode[])[0]).toMatchObject({ id: 'a', status: 'exited', exitCode: 0 })
    t.close('a')
    expect(p.saveAgents).toHaveBeenCalledTimes(3)
    expect(p.saveAgents.mock.calls.at(-1)![0]).toEqual([])
  })
  it('persist: cap 500 MRU no snapshot', () => {
    const p = fakePersist()
    const t = new AgentTree(() => 1, p)
    for (let i = 0; i < 510; i++) open(t, `n${i}`)
    const last = p.saveAgents.mock.calls.at(-1)![0] as AgentNode[]
    expect(last).toHaveLength(500)
    expect(last[0].id).toBe('n10')     // os 10 mais antigos ficam de fora
    expect(last.at(-1)!.id).toBe('n509')
  })
})
