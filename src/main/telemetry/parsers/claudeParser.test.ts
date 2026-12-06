import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseClaudeLine, ClaudeAccumulator } from './claudeParser'

const fixture = readFileSync(join(__dirname, 'fixtures/claude-session.jsonl'), 'utf8').split('\n').filter(Boolean)

describe('parseClaudeLine', () => {
  it('parseia linha assistant válida', () => {
    const e = parseClaudeLine(fixture[1])
    expect(e).toEqual({ msgId: 'msg_001', model: 'claude-sonnet-5', usage: { input_tokens: 100, output_tokens: 20, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 } })
  })
  it('ignora linha type=user', () => { expect(parseClaudeLine(fixture[0])).toBeNull() })
  it('ignora model <synthetic>', () => { expect(parseClaudeLine(fixture[3])).toBeNull() })
  it('ignora isApiErrorMessage', () => { expect(parseClaudeLine(fixture[4])).toBeNull() })
  it('ignora JSON quebrado', () => { expect(parseClaudeLine(fixture[5])).toBeNull() })
  it('ignora JSON válido mas shape inesperado', () => { expect(parseClaudeLine('{"type":"assistant","message":{}}')).toBeNull() })
  it('rejects invalid counters so they cannot corrupt sums or prices', () => {
    const entry = (usage: string) => '{"type":"assistant","message":{"id":"fixture","model":"fixture","usage":' + usage + '}}'
    for (const usage of [
      '{"input_tokens":1e309,"output_tokens":1}',
      '{"input_tokens":-1,"output_tokens":1}',
      '{"input_tokens":1,"output_tokens":1,"cache_read_input_tokens":"4"}',
    ]) expect(parseClaudeLine(entry(usage))).toBeNull()
    expect(parseClaudeLine(entry('{"input_tokens":0,"output_tokens":1}'))).toMatchObject({ usage: { input_tokens: 0, output_tokens: 1 } })
  })
  it('nunca lança em entrada arbitrária', () => {
    expect(() => parseClaudeLine('')).not.toThrow()
    expect(() => parseClaudeLine('{}')).not.toThrow()
    expect(() => parseClaudeLine('null')).not.toThrow()
    expect(() => parseClaudeLine('42')).not.toThrow()
  })
})

describe('ClaudeAccumulator', () => {
  it('dedupe por msgId: última ocorrência vence (usage progressiva do streaming)', () => {
    const acc = new ClaudeAccumulator()
    acc.add(parseClaudeLine(fixture[1])!) // msg_001, output 20
    acc.add(parseClaudeLine(fixture[1 + 1])!) // msg_001 de novo, output 50 (vence)
    const t = acc.totals()
    expect(t.tokensOut).toBe(50)
    expect(t.tokensIn).toBe(100)
  })

  it('múltiplos modelos na mesma sessão: totals + perModel', () => {
    const acc = new ClaudeAccumulator()
    for (const line of fixture) {
      const e = parseClaudeLine(line)
      if (e) acc.add(e)
    }
    const t = acc.totals()
    // msg_001 (última: in 100/out 50) + msg_004 (opus: in 200/out 80, cacheWrite 30, cacheRead 10)
    expect(t.tokensIn).toBe(300)
    expect(t.tokensOut).toBe(130)
    expect(t.cacheWrite).toBe(30)
    expect(t.cacheRead).toBe(10)
    expect(t.perModel.get('claude-sonnet-5')).toEqual({ tokensIn: 100, tokensOut: 50, cacheRead: 0, cacheWrite: 0 })
    expect(t.perModel.get('claude-opus-4-1')).toEqual({ tokensIn: 200, tokensOut: 80, cacheRead: 10, cacheWrite: 30 })
  })

  it('cap de 5000 ids: fold sem perda de total', () => {
    const acc = new ClaudeAccumulator()
    const N = 5_010
    for (let i = 0; i < N; i++) {
      acc.add({ msgId: `msg_${i}`, model: 'claude-sonnet-5', usage: { input_tokens: 1, output_tokens: 1 } })
    }
    const t = acc.totals()
    expect(t.tokensIn).toBe(N)
    expect(t.tokensOut).toBe(N)
    // Each of the N independent records contributes one token to this model on every read.
    expect(t.perModel.get('claude-sonnet-5')?.tokensIn).toBe(N)
    expect(acc.totals().perModel.get('claude-sonnet-5')?.tokensIn).toBe(N)
  })
})
