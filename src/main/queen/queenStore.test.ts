import { describe, it, expect, vi, beforeEach } from 'vitest'

const { mockStore, data } = vi.hoisted(() => {
  const data: Record<string, unknown> = {}
  const mockStore = { get: (k: string) => data[k], set: vi.fn((k: string, v: unknown) => { data[k] = v }) }
  return { mockStore, data }
})
vi.mock('electron-store', () => ({ default: vi.fn(function () { return mockStore }) }))
import { QueenStore } from './queenStore'

beforeEach(() => { for (const k of Object.keys(data)) delete data[k]; mockStore.set.mockClear() })

describe('QueenStore', () => {
  it('loadMailbox/loadAgents devolvem vazio quando ausente', () => {
    const s = new QueenStore()
    expect(s.loadMailbox()).toEqual({})
    expect(s.loadAgents()).toEqual([])
  })
  it('round-trip mailbox e agents', () => {
    const s = new QueenStore()
    const mb = { b: [{ id: 'm1', from: 'a', to: 'b', text: 'oi', ts: 1, read: false }] }
    s.saveMailbox(mb)
    expect(s.loadMailbox()).toEqual(mb)
    const agents = [{ id: 'a1', name: 'a1', command: 'x', status: 'exited' as const, exitCode: 0, createdAt: 1 }]
    s.saveAgents(agents)
    expect(s.loadAgents()).toEqual(agents)
  })
  it('loadAgents descarta nós com shape inesperado (filtro defensivo)', () => {
    data['agents'] = [
      { id: 'ok', name: 'ok', command: 'x', status: 'running', createdAt: 1 },
      { id: 'sem-status', name: 'n', command: 'x', createdAt: 1 },
      { id: 42, name: 'id-numerico', command: 'x', status: 'exited', createdAt: 1 },
      'string-solta',
      null,
    ]
    const s = new QueenStore()
    expect(s.loadAgents().map((n) => n.id)).toEqual(['ok'])
  })
  it('conteúdo corrompido no mailbox → {}', () => {
    data['mailbox'] = 'corrompido'
    expect(new QueenStore().loadMailbox()).toEqual({})
  })
  it('falha de escrita não propaga', () => {
    const s = new QueenStore()
    mockStore.set.mockImplementationOnce(() => { throw new Error('disco cheio') })
    expect(() => s.saveMailbox({})).not.toThrow()
    mockStore.set.mockImplementationOnce(() => { throw new Error('disco cheio') })
    expect(() => s.saveAgents([])).not.toThrow()
  })
})
