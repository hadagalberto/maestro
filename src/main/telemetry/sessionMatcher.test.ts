import { describe, it, expect } from 'vitest'
import { updateMatcher, EMPTY_MATCHER_STATE, type Candidate } from './sessionMatcher'

const noClaims = new Set<string>()

describe('updateMatcher', () => {
  it('bind após 2 hits correlacionados (arquivo cresce + pane com output recente)', () => {
    let state = EMPTY_MATCHER_STATE
    const spawnedAt = 1_000
    // poll 1: primeira observação do candidato (sem crescimento detectável ainda)
    let c: Candidate[] = [{ file: 's1.jsonl', mtimeMs: 1_000, sizeBytes: 10 }]
    let r = updateMatcher(state, c, 1_200, 1_200, noClaims, spawnedAt)
    expect(r.bound).toBeNull()
    state = r.state

    // poll 2: cresceu, pane teve output recente → hit 1
    c = [{ file: 's1.jsonl', mtimeMs: 1_000, sizeBytes: 30 }]
    r = updateMatcher(state, c, 3_000, 3_000, noClaims, spawnedAt)
    expect(r.bound).toBeNull()
    state = r.state

    // poll 3: cresceu de novo, ainda correlacionado → hit 2 → bind
    c = [{ file: 's1.jsonl', mtimeMs: 1_000, sizeBytes: 60 }]
    r = updateMatcher(state, c, 5_000, 5_000, noClaims, spawnedAt)
    expect(r.bound).toBe('s1.jsonl')
  })

  it('arquivo que cresce sem output correlacionado do pane nunca binda', () => {
    let state = EMPTY_MATCHER_STATE
    const spawnedAt = 1_000
    let c: Candidate[] = [{ file: 'external.jsonl', mtimeMs: 1_000, sizeBytes: 10 }]
    // paneOutputAt null = pane nunca teve output "recente" o suficiente
    let r = updateMatcher(state, c, null, 1_200, noClaims, spawnedAt)
    state = r.state
    for (let t = 2; t <= 10; t++) {
      c = [{ file: 'external.jsonl', mtimeMs: 1_000, sizeBytes: 10 * t }]
      r = updateMatcher(state, c, null, 1_200 * t, noClaims, spawnedAt)
      state = r.state
      expect(r.bound).toBeNull()
    }
  })

  it('claim exclusivo: arquivo já vinculado a outro pane nunca binda de novo', () => {
    const claimed = new Set(['s1.jsonl'])
    let state = EMPTY_MATCHER_STATE
    const spawnedAt = 1_000
    let c: Candidate[] = [{ file: 's1.jsonl', mtimeMs: 1_000, sizeBytes: 10 }]
    let r = updateMatcher(state, c, 1_200, 1_200, claimed, spawnedAt)
    state = r.state
    for (let t = 2; t <= 5; t++) {
      c = [{ file: 's1.jsonl', mtimeMs: 1_000, sizeBytes: 10 * t }]
      r = updateMatcher(state, c, 1_200 * t, 1_200 * t, claimed, spawnedAt)
      state = r.state
    }
    expect(r.bound).toBeNull()
  })

  it('resume: mtime antigo que volta a crescer também correlaciona e binda', () => {
    let state = EMPTY_MATCHER_STATE
    const spawnedAt = 100_000 // spawn muito depois do arquivo antigo
    let c: Candidate[] = [{ file: 'old-session.jsonl', mtimeMs: 1_000, sizeBytes: 500 }]
    let r = updateMatcher(state, c, 100_100, 100_100, noClaims, spawnedAt)
    state = r.state
    c = [{ file: 'old-session.jsonl', mtimeMs: 100_050, sizeBytes: 700 }]
    r = updateMatcher(state, c, 102_000, 102_000, noClaims, spawnedAt)
    state = r.state
    c = [{ file: 'old-session.jsonl', mtimeMs: 102_000, sizeBytes: 900 }]
    r = updateMatcher(state, c, 103_000, 103_000, noClaims, spawnedAt)
    expect(r.bound).toBe('old-session.jsonl')
  })

  it('empate em 2 hits simultâneos: resolve por mtimeMs mais próximo do spawn', () => {
    let state = EMPTY_MATCHER_STATE
    const spawnedAt = 1_000
    let c: Candidate[] = [
      { file: 'near.jsonl', mtimeMs: 900, sizeBytes: 10 },
      { file: 'far.jsonl', mtimeMs: 5_000, sizeBytes: 10 },
    ]
    let r = updateMatcher(state, c, 1_100, 1_100, noClaims, spawnedAt)
    state = r.state
    c = [
      { file: 'near.jsonl', mtimeMs: 900, sizeBytes: 20 },
      { file: 'far.jsonl', mtimeMs: 5_000, sizeBytes: 20 },
    ]
    r = updateMatcher(state, c, 2_000, 2_000, noClaims, spawnedAt)
    state = r.state
    c = [
      { file: 'near.jsonl', mtimeMs: 900, sizeBytes: 30 },
      { file: 'far.jsonl', mtimeMs: 5_000, sizeBytes: 30 },
    ]
    r = updateMatcher(state, c, 3_000, 3_000, noClaims, spawnedAt)
    expect(r.bound).toBe('near.jsonl')
  })
})
