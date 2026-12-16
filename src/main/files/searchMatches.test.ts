import { expect, it } from 'vitest'
import { RegexMatcher } from './searchMatches'

it('matches backreferences in a worker and rejects an aborted search', async () => {
  const ac = new AbortController()
  const matcher = new RegexMatcher(/\b(\w+) \1\b/, ac.signal)
  try {
    // A backreference matches the same word, so only the second line qualifies.
    expect(await matcher.match('one two\none one\n')).toEqual([{ line: 2, text: 'one one' }])
    const next = matcher.match('two two')
    ac.abort(new Error('fixture cancellation'))
    await expect(next).rejects.toThrow('fixture cancellation')
  } finally { await matcher.close() }
})
