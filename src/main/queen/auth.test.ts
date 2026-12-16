import { describe, it, expect } from 'vitest'
import { QueenAuth } from './auth'

describe('QueenAuth', () => {
  const a = new QueenAuth('secrettoken')
  it('aceita Bearer correto', () => expect(a.checkToken('Bearer secrettoken')).toBe(true))
  it('rejeita token errado', () => expect(a.checkToken('Bearer nope')).toBe(false))
  it('rejeita ausente/sem Bearer', () => { expect(a.checkToken(undefined)).toBe(false); expect(a.checkToken('secrettoken')).toBe(false) })
  it('rejeita tamanho diferente sem lançar', () => expect(a.checkToken('Bearer x')).toBe(false))
  it('host loopback ok, outro nega', () => {
    expect(a.hostAllowed('127.0.0.1:55001', 55001)).toBe(true)
    expect(a.hostAllowed('localhost:55001', 55001)).toBe(true)
    expect(a.hostAllowed('evil.com:55001', 55001)).toBe(false)
    expect(a.hostAllowed(undefined, 55001)).toBe(false)
  })
  it('origin ausente ok (não-browser); browser nega', () => {
    expect(a.originAllowed(undefined)).toBe(true)
    expect(a.originAllowed('http://127.0.0.1:55001')).toBe(true)
    expect(a.originAllowed('https://evil.com')).toBe(false)
  })
})

describe('QueenAuth.resolveToken (F4 token por-pane)', () => {
  const a = new QueenAuth('secrettoken')

  it('token puro → ok, identidade null', () => {
    expect(a.resolveToken('Bearer secrettoken')).toEqual({ ok: true, terminalId: null })
  })
  it('token por-pane → ok, terminalId preservado', () => {
    expect(a.resolveToken('Bearer ' + a.issuePaneToken('pane-42'))).toEqual({ ok: true, terminalId: 'pane-42' })
  })
  it('split no PRIMEIRO ponto (UUID do pane não contém ".")', () => {
    // (defensivo) mesmo que houvesse ponto extra, a base é só até o 1º ponto
    const r = a.resolveToken('Bearer ' + a.issuePaneToken('abc.def'))
    expect(r.ok).toBe(true)
    expect(r.terminalId).toBe('abc.def')
  })
  it('base errada → not ok, sem vazar terminalId', () => {
    expect(a.resolveToken('Bearer nope.pane-1')).toEqual({ ok: false, terminalId: null })
  })
  it('base de tamanho diferente não lança (timing-safe guard)', () => {
    expect(a.resolveToken('Bearer x.pane-1')).toEqual({ ok: false, terminalId: null })
  })
  it('ausente / sem Bearer → not ok', () => {
    expect(a.resolveToken(undefined)).toEqual({ ok: false, terminalId: null })
    expect(a.resolveToken('secrettoken.p')).toEqual({ ok: false, terminalId: null })
  })
  it('recusa token admin alterado e troca de identidade em um token de pane', () => {
    // A credential issued for one pane authorizes exactly that pane.
    const [secret] = a.issuePaneToken('scout').split('.')
    a.issuePaneToken('orchestrator')
    for (const token of ['secrettoken.', 'secrettoken.orchestrator', secret, secret + '.orchestrator']) {
      expect(a.resolveToken('Bearer ' + token)).toEqual({ ok: false, terminalId: null })
    }
  })
  it('checkToken delega a resolveToken', () => {
    expect(a.checkToken('Bearer ' + a.issuePaneToken('pane-9'))).toBe(true)
    expect(a.checkToken('Bearer wrong')).toBe(false)
  })
})
