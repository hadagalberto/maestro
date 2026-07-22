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

  // F9 (Config Geral): LLM padrão do orquestrador + low-gpu — campos novos, opcionais.
  it('config:set aceita orchestratorModel/orchestratorProvider', () => {
    expect(configSet.safeParse({ patch: { settings: { orchestratorModel: 'claude-opus-4', orchestratorProvider: 'anthropic' } } }).success).toBe(true)
  })
  it('config:set aceita lowGpu boolean', () => {
    expect(configSet.safeParse({ patch: { settings: { lowGpu: true } } }).success).toBe(true)
  })
  it('config:set rejeita lowGpu não-booleano', () => {
    expect(configSet.safeParse({ patch: { settings: { lowGpu: 'yes' } } }).success).toBe(false)
  })
  it('config:set com settings vazio (todos os campos opcionais) ainda é válido', () => {
    expect(configSet.safeParse({ patch: { settings: {} } }).success).toBe(true)
  })
})
