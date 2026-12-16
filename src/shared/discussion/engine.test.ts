import { describe, it, expect } from 'vitest'
import { runDiscussion } from './engine'
import { MockAdapter } from './mockAdapter'
import { assignRoles, buildFlow } from './templates'
import type { DiscussionEvent, DiscussionInput, FlowSpec, RunDeps } from './types'

function fixedDeps(responder: (role: string, n: number) => string, signal = new AbortController().signal): RunDeps {
  let i = 0
  return { adapter: new MockAdapter((req, n) => responder(req.role, n)), now: () => 1000, ids: () => `id${i++}`, signal }
}

async function collect(input: DiscussionInput, deps: RunDeps) {
  const events: DiscussionEvent[] = []
  const gen = runDiscussion(input, deps)
  let res = await gen.next()
  while (!res.done) { events.push(res.value); res = await gen.next() }
  return { events, result: res.value }
}

// Flow mínimo de 1 fase com o transcript embutido no prompt: permite assertar
// exatamente o que cada speaker enxerga da própria rodada.
function roundFlow(mode: 'sequential' | 'parallel', maxRound = 1): { input: DiscussionInput } {
  const flow: FlowSpec = {
    id: 'f', kind: 'custom', maxRounds: maxRound, windowTurns: 12, phases: [
      { id: 'p1', label: 'P1', speakers: { kind: 'all' }, mode,
        template: (ctx) => ({ prompt: `so-far:${ctx.transcript.map((t) => t.text).join('|')}` }),
        ...(maxRound > 1 ? { repeat: { until: 'maxRounds' as const, max: maxRound } } : {}) },
    ],
  }
  const participants = [
    { id: 'a1', role: 'first', profileId: 'a' },
    { id: 'b1', role: 'second', profileId: 'b' },
  ]
  const orchestrator = { id: 'orch', role: 'orchestrator', profileId: 'a' }
  return { input: { topic: 't', flow, participants, orchestrator, autonomous: true } }
}

function decisionInput(autonomous = true): DiscussionInput {
  const participants = assignRoles('decision', ['claude', 'codex'])
  const orchestrator = { id: 'orch', role: 'orchestrator', profileId: 'claude' }
  return { topic: 'spaces vs tabs', flow: buildFlow('decision', participants), participants, orchestrator, autonomous }
}

describe('runDiscussion', () => {
  it('roda decision: turnos dos participantes + synthesis + card decision; status done', async () => {
    const { events, result } = await collect(decisionInput(), fixedDeps((role) =>
      role === 'orchestrator' ? '{"kind":"decision","title":"T","body":"spaces win","dissents":["con disagrees"]}' : `pos:${role}`))
    expect(events.some((e) => e.type === 'turn-end')).toBe(true)
    expect(events.some((e) => e.type === 'synthesis')).toBe(true)
    const card = events.find((e) => e.type === 'card') as Extract<DiscussionEvent, { type: 'card' }>
    expect(card.card.kind).toBe('decision')
    expect(card.card.dissents).toContain('con disagrees')
    expect(result.status).toBe('done')
  })

  it('card inválido -> note fallback após re-ask', async () => {
    let orchCalls = 0
    const { events } = await collect(decisionInput(), fixedDeps((role) => {
      if (role === 'orchestrator') { orchCalls++; return 'not json at all' }
      return 'x'
    }))
    const card = events.find((e) => e.type === 'card') as Extract<DiscussionEvent, { type: 'card' }>
    expect(card.card.kind).toBe('note')
    expect(orchCalls).toBeGreaterThanOrEqual(2) // synthesis + 1 re-ask
  })

  it('respeita repeat.max em rebut (não passa de max rodadas)', async () => {
    const { events } = await collect(decisionInput(), fixedDeps((role) => role === 'orchestrator' ? '{"kind":"decision","title":"t","body":"b"}' : 'y'))
    const boundaries = events.filter((e) => e.type === 'round-boundary').length
    expect(boundaries).toBeLessThanOrEqual(3)
  })

  it('abort -> status aborted', async () => {
    const ac = new AbortController(); ac.abort()
    const { result } = await collect(decisionInput(), fixedDeps(() => 'x', ac.signal))
    expect(result.status).toBe('aborted')
  })

  it('sequential: speaker N vê os turnos 1..N-1 da MESMA rodada', async () => {
    const { input } = roundFlow('sequential')
    const prompts: Record<string, string> = {}
    const deps: RunDeps = {
      adapter: new MockAdapter((req) => { prompts[req.role] = req.prompt; return `resp:${req.role}` }),
      now: () => 1, ids: (() => { let i = 0; return () => `id${i++}` })(), signal: new AbortController().signal,
    }
    await collect(input, deps)
    expect(prompts['first']).toBe('so-far:')
    expect(prompts['second']).toBe('so-far:resp:first')   // rebuttal real
  })

  it('parallel: speakers NÃO veem turnos da mesma rodada (regressão)', async () => {
    const { input } = roundFlow('parallel')
    const prompts: Record<string, string> = {}
    const deps: RunDeps = {
      adapter: new MockAdapter((req) => { prompts[req.role] = req.prompt; return `resp:${req.role}` }),
      now: () => 1, ids: (() => { let i = 0; return () => `id${i++}` })(), signal: new AbortController().signal,
    }
    await collect(input, deps)
    expect(prompts['first']).toBe('so-far:')
    expect(prompts['second']).toBe('so-far:')
  })

  it('abort no meio do sequential preserva os turnos já emitidos', async () => {
    const { input } = roundFlow('sequential', 2)
    const ac = new AbortController()
    const deps: RunDeps = {
      adapter: new MockAdapter((req) => { if (req.role === 'first') ac.abort(); return `resp:${req.role}` }),
      now: () => 1, ids: (() => { let i = 0; return () => `id${i++}` })(), signal: ac.signal,
    }
    const { events, result } = await collect(input, deps)
    const ends = events.filter((e) => e.type === 'turn-end') as Extract<DiscussionEvent, { type: 'turn-end' }>[]
    expect(ends.map((e) => e.turn.text)).toEqual(['resp:first'])
    expect(result.status).toBe('aborted')
  })

  it.each(['sequential', 'parallel'] as const)('persiste abort no fim da única rodada %s', async (mode) => {
    const { input } = roundFlow(mode)
    const controller = new AbortController()
    const { result } = await collect(input, fixedDeps((role) => {
      if (role === 'second') controller.abort()
      return role
    }, controller.signal))

    // Both participants had been called by the time the second canceled.
    // Keep their available replies and report cancellation even with no next phase.
    expect(result.transcript.map((turn) => turn.text)).toEqual(['first', 'second'])
    expect(result.status).toBe('aborted')
  })

  it('não pede outra síntese quando a primeira foi cancelada', async () => {
    const controller = new AbortController()
    let synthesisCalls = 0
    const { events, result } = await collect(decisionInput(), fixedDeps((role) => {
      if (role !== 'orchestrator') return 'reply'
      synthesisCalls++
      controller.abort()
      return 'partial answer'
    }, controller.signal))

    // A cancellation keeps the recorded partial reply and prevents a retry or card.
    expect(synthesisCalls).toBe(1)
    expect(events).toContainEqual(expect.objectContaining({
      type: 'synthesis', turn: expect.objectContaining({ text: 'partial answer' }),
    }))
    expect(result.cards).toEqual([])
    expect(result.status).toBe('aborted')
  })

  it('gate approval (não autônomo) suspende e resume', async () => {
    const participants = assignRoles('custom', ['a', 'b'])
    const orchestrator = { id: 'orch', role: 'orchestrator', profileId: 'a' }
    const flow = buildFlow('custom', participants)
    flow.phases[0].gate = 'approval'
    const input: DiscussionInput = { topic: 't', flow, participants, orchestrator, autonomous: false }
    const gen = runDiscussion(input, fixedDeps((role) => role === 'orchestrator' ? '{"kind":"note","title":"t","body":"b"}' : 'z'))
    let res = await gen.next(); let sawAwait = false
    while (!res.done) {
      if (res.value.type === 'awaiting-approval') { sawAwait = true; res = await gen.next({ approve: true } as any) }
      else res = await gen.next()
    }
    expect(sawAwait).toBe(true)
    expect(res.value.status).toBe('done')
  })
})
