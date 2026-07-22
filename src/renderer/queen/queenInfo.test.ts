import { describe, it, expect, beforeEach, vi } from 'vitest'
import { loadQueenEnv, queenEnv } from './queenInfo'

const invoke = vi.fn()

beforeEach(() => {
  invoke.mockReset()
  // @ts-expect-error test stub for window.term
  globalThis.window = { term: { invoke } }
})

describe('queenEnv', () => {
  it('sem cache (queen parada) → {}', async () => {
    invoke.mockResolvedValue({ running: false })
    await loadQueenEnv()
    expect(queenEnv('pane-1')).toEqual({})
  })

  it('com cache → URL crua + token por-pane <base>.<tid> (F4)', async () => {
    invoke.mockResolvedValue({
      running: true,
      url: 'http://127.0.0.1:4517/mcp',
      token: 'tok_abc',
    })
    await loadQueenEnv()
    expect(queenEnv('pane-xyz')).toEqual({
      MAESTRO_MCP_URL: 'http://127.0.0.1:4517/mcp',
      MAESTRO_MCP_TOKEN: 'tok_abc.pane-xyz',
    })
  })

  it('token por-pane diferente por pane (mesmo cache); URL igual', async () => {
    invoke.mockResolvedValue({
      running: true,
      url: 'http://127.0.0.1:4517/mcp',
      token: 'tok',
    })
    await loadQueenEnv()
    expect(queenEnv('a').MAESTRO_MCP_TOKEN).toBe('tok.a')
    expect(queenEnv('b').MAESTRO_MCP_TOKEN).toBe('tok.b')
    expect(queenEnv('a').MAESTRO_MCP_URL).toBe('http://127.0.0.1:4517/mcp')
  })

  it('loadQueenEnv com queen parada limpa cache anterior', async () => {
    invoke.mockResolvedValueOnce({
      running: true,
      url: 'http://127.0.0.1:4517/mcp',
      token: 'tok',
    })
    await loadQueenEnv()
    expect(queenEnv('p').MAESTRO_MCP_TOKEN).toBe('tok.p')

    invoke.mockResolvedValueOnce({ running: false })
    await loadQueenEnv()
    expect(queenEnv('p')).toEqual({})
  })
})
