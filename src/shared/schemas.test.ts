import { describe, it, expect } from 'vitest'
import { ptyCreate, shellOpen, configSet, catalogItemSchema } from './schemas'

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
  it('config:set aceita orchestratorModel', () => {
    expect(configSet.safeParse({ patch: { settings: { orchestratorModel: 'claude-opus-4' } } }).success).toBe(true)
  })
  // orchestratorProvider foi removido (S4-B: provider é responsabilidade da tela Providers).
  // settingsPatchSchema não é strict, então chaves desconhecidas em patches antigos são
  // descartadas silenciosamente em vez de rejeitadas — config:set de máquinas com o campo
  // legado continua funcionando.
  it('config:set descarta chave desconhecida (ex: orchestratorProvider legado) sem erro', () => {
    const result = configSet.safeParse({ patch: { settings: { orchestratorModel: 'claude-opus-4', orchestratorProvider: 'anthropic' } } })
    expect(result.success).toBe(true)
    if (result.success) {
      expect(result.data.patch.settings).not.toHaveProperty('orchestratorProvider')
    }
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

  // core (marketplace unificado): item de catálogo pode ser skill/agent/hook; ausente no
  // JSON de origem (index.json da F5, sem o campo) → default 'skill' (retrocompat total).
  const baseCatalogItem = {
    id: 'x', name: 'X', description: '', version: '1.0.0', tags: [], clis: ['claude'],
    dir: 'skills/x', files: ['SKILL.md'],
  }
  it('catalogItemSchema: item sem type (index antigo) → default skill', () => {
    const r = catalogItemSchema.safeParse(baseCatalogItem)
    expect(r.success).toBe(true)
    if (r.success) expect(r.data.type).toBe('skill')
  })
  it('catalogItemSchema: aceita type agent/hook explícito', () => {
    expect(catalogItemSchema.safeParse({ ...baseCatalogItem, type: 'agent' }).success).toBe(true)
    expect(catalogItemSchema.safeParse({ ...baseCatalogItem, type: 'hook' }).success).toBe(true)
  })
  it('catalogItemSchema: rejeita type desconhecido', () => {
    expect(catalogItemSchema.safeParse({ ...baseCatalogItem, type: 'plugin' }).success).toBe(false)
  })
})
