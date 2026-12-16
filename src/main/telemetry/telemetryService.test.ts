import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { mkdtempSync, mkdirSync, writeFileSync, appendFileSync, rmSync, utimesSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { TelemetryService } from './telemetryService'
import { claudeProjectSlug } from './slug'

let dir: string
let claudeRoot: string
let cwd: string
let t: number

// Alinha o mtime real do arquivo com o relógio sintético `t` — sem isso, o filtro de
// elegibilidade (mtimeMs >= spawnedAt - 2000) compararia contra o wall-clock real, que
// diverge do `t` sintético usado pelos testes (avançamos `t` em saltos de segundos).
function write(file: string, content: string): void {
  writeFileSync(file, content)
  utimesSync(file, new Date(t), new Date(t))
}
function append(file: string, content: string): void {
  appendFileSync(file, content)
  utimesSync(file, new Date(t), new Date(t))
}

function makeSvc(overrides: Partial<{ enabled: () => boolean }> = {}) {
  const emit = vi.fn()
  const enabled = overrides.enabled ?? (() => true)
  const svc = new TelemetryService({
    enabled,
    emit,
    env: { MAESTRO_TELEMETRY_CLAUDE_ROOT: claudeRoot },
    now: () => t,
    pollMs: 2000,
  })
  return { svc, emit }
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'maestro-telemetry-'))
  claudeRoot = join(dir, 'claude-projects')
  mkdirSync(claudeRoot, { recursive: true })
  cwd = join(dir, 'proj')
  mkdirSync(cwd, { recursive: true })
  t = Date.now()
})
afterEach(() => { rmSync(dir, { recursive: true, force: true }) })

function sessionFile(): string {
  const slugDir = join(claudeRoot, claudeProjectSlug(cwd))
  mkdirSync(slugDir, { recursive: true })
  return join(slugDir, 'sess1.jsonl')
}

describe('TelemetryService — integração (roots fake)', () => {
  it('finds yesterday’s Codex rollout on the day daylight saving time ends', () => {
    vi.stubEnv('TZ', 'America/New_York')
    try {
      // Nov 1, 2026 has 25 local hours in New York. At 23:30 EST, subtracting
      // 24 elapsed hours stays on Nov 1 (00:30 EDT). The previous date is Oct 31.
      t = Date.parse('2026-11-01T23:30:00-05:00')
      const sessions = join(dir, 'codex-sessions')
      const previous = join(sessions, '2026', '10', '31')
      mkdirSync(previous, { recursive: true })
      const file = join(previous, 'session.jsonl')
      write(file, JSON.stringify({ type: 'session_meta', payload: { cwd, session_id: 'fixture' } }) + '\n')
      const svc = new TelemetryService({ enabled: () => true, emit: vi.fn(), now: () => t, env: { MAESTRO_TELEMETRY_CODEX_ROOT: sessions } })
      svc.paneOpened({ id: 'codex', command: 'codex', cwd })
      const poll = () => { svc.paneOutput('codex', 10); svc.poll() }
      poll()
      for (const input of [1, 8]) {
        t += 2500
        append(file, JSON.stringify({ type: 'event_msg', payload: { type: 'token_count', info: { total_token_usage: { input_tokens: input, output_tokens: 3 } } } }) + '\n')
        poll()
      }
      expect(svc.snapshot().codex).toMatchObject({ source: 'codex', sessionFile: file, tokensIn: 8, tokensOut: 3 })
    } finally { vi.unstubAllEnvs() }
  })

  it('ignores a rollout whose discovery metadata exceeds the header budget', () => {
    const date = new Date(t)
    const month = String(date.getMonth() + 1).padStart(2, '0')
    const day = String(date.getDate()).padStart(2, '0')
    const sessions = join(dir, 'codex-sessions')
    const today = join(sessions, String(date.getFullYear()), month, day)
    mkdirSync(today, { recursive: true })
    const file = join(today, 'session.jsonl')
    write(file, JSON.stringify({ type: 'session_meta', payload: { cwd, session_id: 'fixture', padding: 'x'.repeat(64 * 1024) } }) + '\n')
    const svc = new TelemetryService({ enabled: () => true, emit: vi.fn(), now: () => t, env: { MAESTRO_TELEMETRY_CODEX_ROOT: sessions } })
    svc.paneOpened({ id: 'codex', command: 'codex', cwd })
    for (let i = 0; i < 3; i++) {
      t += 2500
      append(file, '{"type":"event_msg","payload":{"type":"token_count","info":{"total_token_usage":{"input_tokens":5,"output_tokens":2}}}}\n')
      svc.paneOutput('codex', 10)
      svc.poll()
    }
    expect(svc.snapshot().codex.source).toBe('none')
  })
  it('pane claude fake ganha snapshot real via bind + parse', () => {
    const { svc } = makeSvc()
    const file = sessionFile()
    write(file, '{"type":"user","message":{"content":"hi"}}\n')

    svc.paneOpened({ id: 'p1', command: 'claude', cwd })
    svc.paneOutput('p1', 10)
    svc.poll() // observa candidato por 1ª vez (sem hit ainda)
    expect(svc.snapshot()['p1'].source).toBe('none')

    t += 2500
    append(file, '{"type":"assistant","message":{"id":"m1","model":"claude-sonnet-5","usage":{"input_tokens":100,"output_tokens":20}}}\n')
    svc.paneOutput('p1', 10)
    svc.poll() // hit 1 (cresceu + output correlacionado)
    expect(svc.snapshot()['p1'].source).toBe('none')

    t += 2500
    append(file, '{"type":"assistant","message":{"id":"m2","model":"claude-sonnet-5","usage":{"input_tokens":50,"output_tokens":30}}}\n')
    svc.paneOutput('p1', 10)
    svc.poll() // hit 2 → bind → re-parse do byte 0 no mesmo ciclo

    const snap = svc.snapshot()['p1']
    expect(snap.source).toBe('claude')
    expect(snap.tokensIn).toBe(150)
    expect(snap.tokensOut).toBe(50)
    expect(snap.costUsd).toBeGreaterThan(0)
    expect(snap.model).toBe('claude-sonnet-5')
  })

  it('flag off: nenhum bind ocorre (comportamento equivalente a "sem acesso a disco" útil)', () => {
    const { svc, emit } = makeSvc({ enabled: () => false })
    const file = sessionFile()
    write(file, '{"type":"assistant","message":{"id":"m1","model":"claude-sonnet-5","usage":{"input_tokens":100,"output_tokens":20}}}\n')

    svc.paneOpened({ id: 'p1', command: 'claude', cwd })
    svc.paneOutput('p1', 10)
    svc.poll()
    t += 2500
    append(file, '{"type":"assistant","message":{"id":"m2","model":"claude-sonnet-5","usage":{"input_tokens":50,"output_tokens":30}}}\n')
    svc.paneOutput('p1', 10)
    svc.poll()
    t += 2500
    svc.paneOutput('p1', 10)
    svc.poll()

    // desligado: emit({}) na 1ª chamada, nunca bindou.
    expect(emit).toHaveBeenCalledWith({})
    expect(svc.snapshot()['p1']).toBeUndefined()
  })

  it('fallback estimator: shell desconhecido usa estimate desde o 1º poll', () => {
    const { svc } = makeSvc()
    svc.paneOpened({ id: 'p1', command: 'bash', cwd })
    svc.paneOutput('p1', 40) // 40 bytes ≈ 10 tokens
    svc.poll()
    const snap = svc.snapshot()['p1']
    expect(snap.source).toBe('estimate')
    expect(snap.tokensOut).toBe(10)
  })

  it('fallback estimator: claude sem arquivo cai em estimate após grace de 30s', () => {
    const { svc } = makeSvc()
    svc.paneOpened({ id: 'p1', command: 'claude', cwd }) // dir de sessão não existe
    svc.paneOutput('p1', 20)
    svc.poll()
    expect(svc.snapshot()['p1'].source).toBe('none')

    t += 31_000
    svc.paneOutput('p1', 20)
    svc.poll()
    expect(svc.snapshot()['p1'].source).toBe('estimate')
  })

  it('paneRemoved libera claim: outro pane pode bindar o mesmo arquivo depois, e o pane some do snapshot', () => {
    const { svc: svcA } = makeSvc()
    const file = sessionFile()
    write(file, '{"type":"assistant","message":{"id":"m1","model":"claude-sonnet-5","usage":{"input_tokens":10,"output_tokens":5}}}\n')
    svcA.paneOpened({ id: 'pA', command: 'claude', cwd })
    svcA.paneOutput('pA', 10)
    svcA.poll()
    t += 2500
    append(file, '{"type":"assistant","message":{"id":"m2","model":"claude-sonnet-5","usage":{"input_tokens":10,"output_tokens":5}}}\n')
    svcA.paneOutput('pA', 10)
    svcA.poll()
    t += 2500
    append(file, '{"type":"assistant","message":{"id":"m3","model":"claude-sonnet-5","usage":{"input_tokens":10,"output_tokens":5}}}\n')
    svcA.paneOutput('pA', 10)
    svcA.poll()
    expect(svcA.snapshot()['pA'].source).toBe('claude')

    // paneRemoved (usuário tirou o pane do grid) — some do snapshot, diferente de paneClosed.
    svcA.paneRemoved('pA')
    expect(svcA.snapshot()['pA']).toBeUndefined()

    // 2º "pane" simulado na MESMA instância (claim é global no service) — como o arquivo
    // já foi liberado, um pane B deve poder correlacionar e bindar o mesmo arquivo.
    svcA.paneOpened({ id: 'pB', command: 'claude', cwd })
    svcA.paneOutput('pB', 10)
    svcA.poll()
    t += 2500
    append(file, '{"type":"assistant","message":{"id":"m4","model":"claude-sonnet-5","usage":{"input_tokens":10,"output_tokens":5}}}\n')
    svcA.paneOutput('pB', 10)
    svcA.poll() // hit 1
    t += 2500
    append(file, '{"type":"assistant","message":{"id":"m5","model":"claude-sonnet-5","usage":{"input_tokens":10,"output_tokens":5}}}\n')
    svcA.paneOutput('pB', 10)
    svcA.poll() // hit 2 → bind
    expect(svcA.snapshot()['pB'].source).toBe('claude')
  })

  it('paneClosed congela o snapshot (§4.14) em vez de fazer o pane desaparecer', () => {
    const { svc } = makeSvc()
    const file = sessionFile()
    write(file, '{"type":"assistant","message":{"id":"m1","model":"claude-sonnet-5","usage":{"input_tokens":10,"output_tokens":5}}}\n')
    svc.paneOpened({ id: 'p1', command: 'claude', cwd })
    svc.paneOutput('p1', 10)
    svc.poll()
    t += 2500
    append(file, '{"type":"assistant","message":{"id":"m2","model":"claude-sonnet-5","usage":{"input_tokens":10,"output_tokens":5}}}\n')
    svc.paneOutput('p1', 10)
    svc.poll()
    t += 2500
    append(file, '{"type":"assistant","message":{"id":"m3","model":"claude-sonnet-5","usage":{"input_tokens":10,"output_tokens":5}}}\n')
    svc.paneOutput('p1', 10)
    svc.poll() // bind + acumula
    const before = svc.snapshot()['p1']
    expect(before.source).toBe('claude')
    expect(before.tokensIn).toBe(30)

    svc.paneClosed('p1') // simula onExit
    const frozen = svc.snapshot()['p1']
    expect(frozen).toEqual(before) // congelado no valor de antes de fechar, não desapareceu

    t += 100_000 // tempo passa, nada deve mudar o valor congelado
    svc.poll()
    expect(svc.snapshot()['p1']).toEqual(frozen)
  })

  it('paneClosed + paneOpened do mesmo id (auto-restart): totais preservados e claim re-adquirido', () => {
    const { svc } = makeSvc()
    const file = sessionFile()
    write(file, '{"type":"assistant","message":{"id":"m1","model":"claude-sonnet-5","usage":{"input_tokens":10,"output_tokens":5}}}\n')
    svc.paneOpened({ id: 'p1', command: 'claude', cwd })
    svc.paneOutput('p1', 10)
    svc.poll()
    t += 2500
    append(file, '{"type":"assistant","message":{"id":"m2","model":"claude-sonnet-5","usage":{"input_tokens":10,"output_tokens":5}}}\n')
    svc.paneOutput('p1', 10)
    svc.poll()
    t += 2500
    append(file, '{"type":"assistant","message":{"id":"m3","model":"claude-sonnet-5","usage":{"input_tokens":10,"output_tokens":5}}}\n')
    svc.paneOutput('p1', 10)
    svc.poll()
    const before = svc.snapshot()['p1']
    expect(before.tokensIn).toBe(30)

    svc.paneClosed('p1') // onExit
    svc.paneOpened({ id: 'p1', command: 'claude', cwd }) // pty:create do auto-restart, mesmo id

    // arquivo continua reivindicado pelo mesmo pane (reader não voltou pro byte 0).
    t += 2500
    append(file, '{"type":"assistant","message":{"id":"m4","model":"claude-sonnet-5","usage":{"input_tokens":10,"output_tokens":5}}}\n')
    svc.paneOutput('p1', 10)
    svc.poll()

    const after = svc.snapshot()['p1']
    expect(after.source).toBe('claude')
    // total da vida do pane soma a sessão de antes do restart + a nova linha (Apêndice).
    expect(after.tokensIn).toBe(40)
  })

  it('>50 linhas ruins consecutivas → unbind + fallback estimate (1 warn só)', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { svc } = makeSvc()
    const file = sessionFile()
    write(file, '{"type":"assistant","message":{"id":"m1","model":"claude-sonnet-5","usage":{"input_tokens":10,"output_tokens":5}}}\n')
    svc.paneOpened({ id: 'p1', command: 'claude', cwd })
    svc.paneOutput('p1', 10)
    svc.poll()
    t += 2500
    append(file, '{"type":"assistant","message":{"id":"m2","model":"claude-sonnet-5","usage":{"input_tokens":10,"output_tokens":5}}}\n')
    svc.paneOutput('p1', 10)
    svc.poll()
    t += 2500
    append(file, '{"type":"assistant","message":{"id":"m3","model":"claude-sonnet-5","usage":{"input_tokens":10,"output_tokens":5}}}\n')
    svc.paneOutput('p1', 10)
    svc.poll()
    expect(svc.snapshot()['p1'].source).toBe('claude') // bindou

    // formato "mudou": 51 linhas corrompidas consecutivas no arquivo vinculado
    t += 2500
    const junk = Array.from({ length: 51 }, (_, i) => `not json at all #${i}`).join('\n') + '\n'
    append(file, junk)
    svc.paneOutput('p1', 10)
    svc.poll()

    t += 31_000 // além da grace do estimator, pra sair de 'none' e virar 'estimate'
    svc.paneOutput('p1', 10)
    svc.poll()

    expect(svc.snapshot()['p1'].source).toBe('estimate')
    expect(warnSpy).toHaveBeenCalledTimes(1)
    expect(warnSpy).toHaveBeenCalledWith('[telemetry] formato inesperado', file)
    warnSpy.mockRestore()
  })
})
