import { describe, it, expect } from 'vitest'
import { nextStatus, statusColor, statusLabel, type PaneStatus } from './paneLifecycle'

const ALL: PaneStatus[] = ['starting', 'working', 'idle', 'done', 'error', 'closing', 'hibernated']

describe('paneLifecycle.nextStatus', () => {
  it('spawn leva a starting de qualquer estado', () => {
    for (const s of ALL) expect(nextStatus(s, { kind: 'spawn' })).toBe('starting')
  })

  it('hibernate leva a hibernated de qualquer estado', () => {
    for (const s of ALL) expect(nextStatus(s, { kind: 'hibernate' })).toBe('hibernated')
  })

  it('output leva a working só de starting/idle/done', () => {
    expect(nextStatus('starting', { kind: 'output' })).toBe('working')
    expect(nextStatus('idle', { kind: 'output' })).toBe('working')
    expect(nextStatus('done', { kind: 'output' })).toBe('working')
    // demais inalterados
    expect(nextStatus('working', { kind: 'output' })).toBe('working')
    expect(nextStatus('error', { kind: 'output' })).toBe('error')
    expect(nextStatus('closing', { kind: 'output' })).toBe('closing')
    expect(nextStatus('hibernated', { kind: 'output' })).toBe('hibernated')
  })

  it('input leva a working (exceto closing, absorvente)', () => {
    for (const s of ALL) {
      const exp = s === 'closing' ? 'closing' : 'working'
      expect(nextStatus(s, { kind: 'input' })).toBe(exp)
    }
  })

  it('task-done leva a done (exceto closing, absorvente)', () => {
    for (const s of ALL) {
      const exp = s === 'closing' ? 'closing' : 'done'
      expect(nextStatus(s, { kind: 'task-done' })).toBe(exp)
    }
  })

  it('quiet só derruba working para idle', () => {
    expect(nextStatus('working', { kind: 'quiet' })).toBe('idle')
    for (const s of ALL.filter((x) => x !== 'working')) {
      expect(nextStatus(s, { kind: 'quiet' })).toBe(s)
    }
  })

  it('exit: willRestart→starting, code 0→done, code≠0→error', () => {
    expect(nextStatus('working', { kind: 'exit', code: 0, willRestart: true })).toBe('starting')
    expect(nextStatus('working', { kind: 'exit', code: 1, willRestart: true })).toBe('starting')
    expect(nextStatus('working', { kind: 'exit', code: 0, willRestart: false })).toBe('done')
    expect(nextStatus('working', { kind: 'exit', code: 1, willRestart: false })).toBe('error')
    expect(nextStatus('idle', { kind: 'exit', code: 137, willRestart: false })).toBe('error')
  })

  it('closing é absorvente para os sinais de atividade', () => {
    expect(nextStatus('closing', { kind: 'closing' })).toBe('closing')
    expect(nextStatus('closing', { kind: 'output' })).toBe('closing')
    expect(nextStatus('closing', { kind: 'input' })).toBe('closing')
    expect(nextStatus('closing', { kind: 'task-done' })).toBe('closing')
    expect(nextStatus('closing', { kind: 'quiet' })).toBe('closing')
  })
})

describe('paneLifecycle.statusColor/statusLabel', () => {
  it('cobre todos os estados com cor e label', () => {
    for (const s of ALL) {
      expect(statusColor(s)).toMatch(/^#[0-9a-f]{6}$/)
      expect(statusLabel(s)).toBeTruthy()
    }
  })
  it('valores canônicos', () => {
    expect(statusColor('starting')).toBe('#eab308')
    expect(statusColor('working')).toBe('#3fb950')
    expect(statusColor('idle')).toBe('#38bdf8')
    expect(statusColor('done')).toBe('#a78bfa')
    expect(statusColor('error')).toBe('#f87171')
    expect(statusColor('closing')).toBe('#71717a')
    expect(statusColor('hibernated')).toBe('#52525b')
    expect(statusLabel('starting')).toBe('iniciando')
    expect(statusLabel('working')).toBe('trabalhando')
    expect(statusLabel('idle')).toBe('ocioso')
    expect(statusLabel('done')).toBe('concluído')
    expect(statusLabel('error')).toBe('erro')
    expect(statusLabel('closing')).toBe('fechando')
    expect(statusLabel('hibernated')).toBe('hibernado')
  })
})
