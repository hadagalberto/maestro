import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseCodexLine } from './codexParser'

const fixture = readFileSync(join(__dirname, 'fixtures/codex-rollout.jsonl'), 'utf8').split('\n').filter(Boolean)

describe('parseCodexLine', () => {
  it('keeps valid counts and treats malformed cumulative fields as absent', () => {
    const input = '{"type":"event_msg","payload":{"type":"token_count","info":{"total_token_usage":{"input_tokens":3,"cached_input_tokens":-1,"output_tokens":1e309}}}}'
    expect(parseCodexLine(input)).toEqual({ kind: 'tokens', in_: 3, cachedIn: 0, cacheWrite: 0, out: 0 })
  })
  it('session_meta → cwd + sessionId', () => {
    expect(parseCodexLine(fixture[0])).toEqual({ kind: 'meta', cwd: 'E:\\proj', sessionId: 'abc-123' })
  })
  it('token_count → totals (cumulativo)', () => {
    expect(parseCodexLine(fixture[1])).toEqual({ kind: 'tokens', in_: 1000, cachedIn: 200, cacheWrite: 50, out: 300 })
  })
  it('dois eventos token_count: consumidor usa o último, nunca soma', () => {
    const first = parseCodexLine(fixture[1])
    const second = parseCodexLine(fixture[2])
    expect(first).not.toBeNull()
    expect(second).toEqual({ kind: 'tokens', in_: 1500, cachedIn: 300, cacheWrite: 80, out: 450 })
    // o total do segundo evento é o total da sessão, não a soma dos dois
  })
  it('linha de evento desconhecido → null', () => {
    expect(parseCodexLine(fixture[3])).toBeNull()
  })
  it('JSON quebrado → null', () => {
    expect(parseCodexLine(fixture[4])).toBeNull()
  })
  it('nunca lança em entrada arbitrária', () => {
    expect(() => parseCodexLine('')).not.toThrow()
    expect(() => parseCodexLine('{}')).not.toThrow()
    expect(() => parseCodexLine('null')).not.toThrow()
  })
})
