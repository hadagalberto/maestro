import { describe, it, expect } from 'vitest'
import { stripAnsi, isNoiseLine, feedCurrentStep, INITIAL_STEP_STATE, CURRENT_STEP_MAX_LEN } from './currentStep'

describe('stripAnsi', () => {
  it('remove sequências CSI (cor/cursor)', () => {
    expect(stripAnsi('\x1b[32mok\x1b[0m')).toBe('ok')
    expect(stripAnsi('\x1b[2J\x1b[HHello')).toBe('Hello')
  })
  it('remove OSC (título de janela) terminado em BEL ou ST', () => {
    expect(stripAnsi('\x1b]0;my title\x07resto')).toBe('resto')
    expect(stripAnsi('\x1b]0;my title\x1b\\resto')).toBe('resto')
  })
  it('mantém texto plano intocado', () => {
    expect(stripAnsi('linha normal')).toBe('linha normal')
  })
  it('remove controles C0 além de ANSI, preservando \\t', () => {
    expect(stripAnsi('a\x07b\tc')).toBe('ab\tc')
  })
})

describe('isNoiseLine', () => {
  it('vazio/espaço é ruído', () => {
    expect(isNoiseLine('')).toBe(true)
    expect(isNoiseLine('   ')).toBe(true)
  })
  it('desenho de caixa é ruído', () => {
    expect(isNoiseLine('╭─────────────╮')).toBe(true)
    expect(isNoiseLine('│              │')).toBe(true)
  })
  it('prompt solto é ruído', () => {
    expect(isNoiseLine('>')).toBe(true)
    expect(isNoiseLine('❯')).toBe(true)
    expect(isNoiseLine('$')).toBe(true)
  })
  it('linha com conteúdo real não é ruído', () => {
    expect(isNoiseLine('Reading file src/index.ts')).toBe(false)
    expect(isNoiseLine('> escrevendo testes')).toBe(false) // prompt + texto: não é só prompt
  })
})

describe('feedCurrentStep', () => {
  it('pega a última linha não-vazia significativa de um chunk', () => {
    const s = feedCurrentStep(INITIAL_STEP_STATE, 'linha 1\nlinha 2\n')
    expect(s.step).toBe('linha 2')
    expect(s.carry).toBe('')
  })
  it('ignora ruído (box-drawing/prompt/vazio) e mantém o step anterior', () => {
    let s = feedCurrentStep(INITIAL_STEP_STATE, 'Fazendo algo útil\n')
    expect(s.step).toBe('Fazendo algo útil')
    s = feedCurrentStep(s, '╭──╮\n│  │\n\n>\n')
    expect(s.step).toBe('Fazendo algo útil') // ruído não sobrescreve
  })
  it('carrega fragmento incompleto (sem \\n) entre chunks', () => {
    let s = feedCurrentStep(INITIAL_STEP_STATE, 'linha incomp')
    expect(s.step).toBeUndefined()
    expect(s.carry).toBe('linha incomp')
    s = feedCurrentStep(s, 'leta\n')
    expect(s.step).toBe('linha incompleta')
    expect(s.carry).toBe('')
  })
  it('strip ANSI antes de julgar ruído/tamanho', () => {
    const s = feedCurrentStep(INITIAL_STEP_STATE, '\x1b[32mrodando build\x1b[0m\n')
    expect(s.step).toBe('rodando build')
  })
  it('cap de tamanho com reticências', () => {
    const long = 'x'.repeat(CURRENT_STEP_MAX_LEN + 50)
    const s = feedCurrentStep(INITIAL_STEP_STATE, `${long}\n`)
    expect(s.step!.length).toBe(CURRENT_STEP_MAX_LEN + 1) // +1 pelo '…'
    expect(s.step!.endsWith('…')).toBe(true)
  })
  it('\\r no fim da linha (progress bar) não vira parte do step', () => {
    const s = feedCurrentStep(INITIAL_STEP_STATE, 'progresso 50%\r\n')
    expect(s.step).toBe('progresso 50%')
  })
})
