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

  it('com cache → MAESTRO_MCP_URL com ?tid= e token', async () => {
    invoke.mockResolvedValue({
      running: true,
      url: 'http://127.0.0.1:4517/mcp',
      token: 'tok_abc',
    })
    await loadQueenEnv()
    expect(queenEnv('pane-xyz')).toEqual({
      MAESTRO_MCP_URL: 'http://127.0.0.1:4517/mcp?tid=pane-xyz',
      MAESTRO_MCP_TOKEN: 'tok_abc',
    })
  })

  it('tid diferente por pane (mesmo cache)', async () => {
    invoke.mockResolvedValue({
      running: true,
      url: 'http://127.0.0.1:4517/mcp',
      token: 'tok',
    })
    await loadQueenEnv()
    expect(queenEnv('a').MAESTRO_MCP_URL).toBe('http://127.0.0.1:4517/mcp?tid=a')
    expect(queenEnv('b').MAESTRO_MCP_URL).toBe('http://127.0.0.1:4517/mcp?tid=b')
  })

  it('loadQueenEnv com queen parada limpa cache anterior', async () => {
    invoke.mockResolvedValueOnce({
      running: true,
      url: 'http://127.0.0.1:4517/mcp',
      token: 'tok',
    })
    await loadQueenEnv()
    expect(queenEnv('p').MAESTRO_MCP_URL).toContain('?tid=p')

    invoke.mockResolvedValueOnce({ running: false })
    await loadQueenEnv()
    expect(queenEnv('p')).toEqual({})
  })
})
