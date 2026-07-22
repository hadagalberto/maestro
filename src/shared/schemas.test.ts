import { describe, it, expect } from 'vitest'
import { ptyCreate, shellOpen, configSet } from './schemas'

describe('schemas', () => {
  it('aceita payload pty:create válido', () => {
    expect(ptyCreate.safeParse({ id: 'a', command: 'bash', cwd: '/tmp', cols: 80, rows: 24 }).success).toBe(true)
  })
  it('rejeita cols não positivo', () => {
    expect(ptyCreate.safeParse({ id: 'a', command: 'bash', cwd: '/tmp', cols: 0, rows: 24 }).success).toBe(false)
  })
  it('rejeita url inválida em shell:openExternal', () => {
    expect(shellOpen.safeParse({ url: 'not a url' }).success).toBe(false)
  })

  // P1: settings.registryUrl aceita URL válida OU '' (voltar ao default); rejeita lixo.
  it('config:set aceita registryUrl válida', () => {
    expect(configSet.safeParse({ patch: { settings: { registryUrl: 'https://example.com/mirror' } } }).success).toBe(true)
  })
  it('config:set aceita registryUrl vazia (limpar/voltar ao default)', () => {
    expect(configSet.safeParse({ patch: { settings: { registryUrl: '' } } }).success).toBe(true)
  })
  it('config:set rejeita registryUrl inválida e não-vazia', () => {
    expect(configSet.safeParse({ patch: { settings: { registryUrl: 'não é url' } } }).success).toBe(false)
  })
})
