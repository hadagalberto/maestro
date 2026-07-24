import { describe, it, expect, vi, afterEach } from 'vitest'
import { ptyCreate, shellOpen, configSet, catalogItemSchema, catalogIndexSchema, taskTypeSchema, complexitySchema } from './schemas'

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

  // F8 (Harness automático) — taskTypeSchema/complexitySchema (usados também em agent_invoke).
  it('taskTypeSchema aceita os 9 tipos e rejeita lixo', () => {
    for (const t of ['fix', 'feature', 'refactor', 'investigate', 'review', 'test', 'docs', 'design', 'ops']) {
      expect(taskTypeSchema.safeParse(t).success).toBe(true)
    }
    expect(taskTypeSchema.safeParse('security').success).toBe(false)
  })
  it('complexitySchema aceita as 5 faixas e rejeita lixo', () => {
    for (const c of ['trivial', 'simples', 'media', 'complexa', 'fronteira']) {
      expect(complexitySchema.safeParse(c).success).toBe(true)
    }
    expect(complexitySchema.safeParse('extrema').success).toBe(false)
  })

  // F8 (Harness automático) — autoHarness + harnessOverride (config:set/Settings, H6).
  it('config:set aceita autoHarness parcial (só enabled, ou só classifier)', () => {
    expect(configSet.safeParse({ patch: { settings: { autoHarness: { enabled: true } } } }).success).toBe(true)
    expect(configSet.safeParse({ patch: { settings: { autoHarness: { classifier: 'llm' } } } }).success).toBe(true)
  })
  it('config:set rejeita autoHarness.classifier fora do enum', () => {
    expect(configSet.safeParse({ patch: { settings: { autoHarness: { classifier: 'gpt5' } } } }).success).toBe(false)
  })
  it('config:set aceita harnessOverride com patch parcial por tipo', () => {
    const r = configSet.safeParse({
      patch: { settings: { harnessOverride: { docs: { tier: 'forte' }, fix: { skills: ['x', 'y'] } } } },
    })
    expect(r.success).toBe(true)
  })
  it('config:set aceita harnessOverride com briefingProfile parcial (merge campo a campo)', () => {
    const r = configSet.safeParse({
      patch: { settings: { harnessOverride: { fix: { briefingProfile: { verificacao: 'novo texto' } } } } },
    })
    expect(r.success).toBe(true)
  })
  it('config:set rejeita harnessOverride com tier fora do enum', () => {
    const r = configSet.safeParse({ patch: { settings: { harnessOverride: { docs: { tier: 'premium' } } } } })
    expect(r.success).toBe(false)
  })
  it('config:set rejeita harnessOverride com chave de tipo desconhecida', () => {
    const r = configSet.safeParse({ patch: { settings: { harnessOverride: { seguranca: { tier: 'forte' } } } } })
    expect(r.success).toBe(false)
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

  // F8 (App schema+multi) — schema aditivo: type 'mcp' + license/source/author opcionais.
  it('catalogItemSchema: aceita type mcp explícito', () => {
    expect(catalogItemSchema.safeParse({ ...baseCatalogItem, type: 'mcp' }).success).toBe(true)
  })
  it('catalogItemSchema: aceita license/source/author opcionais', () => {
    const r = catalogItemSchema.safeParse({ ...baseCatalogItem, license: 'MIT', source: 'github.com/x/y', author: 'alguém' })
    expect(r.success).toBe(true)
    if (r.success) {
      expect(r.data.license).toBe('MIT')
      expect(r.data.source).toBe('github.com/x/y')
      expect(r.data.author).toBe('alguém')
    }
  })
  it('catalogItemSchema: item sem license/source/author (index antigo) continua válido', () => {
    const r = catalogItemSchema.safeParse(baseCatalogItem)
    expect(r.success).toBe(true)
    if (r.success) {
      expect(r.data.license).toBeUndefined()
      expect(r.data.source).toBeUndefined()
      expect(r.data.author).toBeUndefined()
    }
  })

  // F8 §1 — settings.registries (MultiRegistry): aditivo, array de fontes.
  it('config:set aceita settings.registries', () => {
    const r = configSet.safeParse({
      patch: { settings: { registries: [{ id: 'default', name: 'Maestro', url: 'https://example.com', enabled: true }] } },
    })
    expect(r.success).toBe(true)
  })
  it('config:set rejeita settings.registries com entrada sem enabled', () => {
    const r = configSet.safeParse({
      patch: { settings: { registries: [{ id: 'default', name: 'Maestro', url: 'https://example.com' }] } },
    })
    expect(r.success).toBe(false)
  })
})

// F8 §1 — catalogIndexSchema: parse TOLERANTE. Um item inválido/de tipo desconhecido é
// PULADO (com warn) em vez de derrubar o índice inteiro; itens válidos ao redor sobrevivem.
describe('catalogIndexSchema — parse tolerante', () => {
  const goodItem = {
    id: 'good-item', name: 'Good', description: '', version: '1.0.0', tags: [], clis: ['claude'],
    dir: 'skills/good-item', files: ['SKILL.md'],
  }

  afterEach(() => { vi.restoreAllMocks() })

  it('índice só com itens válidos passa intacto', () => {
    const r = catalogIndexSchema.safeParse({ version: 1, updatedAt: '2026-01-01', items: [goodItem] })
    expect(r.success).toBe(true)
    if (r.success) expect(r.data.items).toHaveLength(1)
  })

  it('item com type desconhecido é pulado; os demais itens do índice sobrevivem', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const badItem = { ...goodItem, id: 'bad-item', type: 'plugin' }
    const r = catalogIndexSchema.safeParse({ version: 1, updatedAt: '2026-01-01', items: [goodItem, badItem] })
    expect(r.success).toBe(true)
    if (r.success) {
      expect(r.data.items.map((it) => it.id)).toEqual(['good-item'])
    }
    expect(warn).toHaveBeenCalled()
  })

  it('item com campo obrigatório ausente é pulado (não derruba o índice)', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const malformed = { id: 'malformed', name: 'X' } // sem description/version/clis/dir/files
    const r = catalogIndexSchema.safeParse({ version: 1, updatedAt: '2026-01-01', items: [goodItem, malformed] })
    expect(r.success).toBe(true)
    if (r.success) expect(r.data.items.map((it) => it.id)).toEqual(['good-item'])
  })

  it('índice com só itens inválidos → items vazio (não falha o parse do índice)', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const r = catalogIndexSchema.safeParse({ version: 1, updatedAt: '2026-01-01', items: [{ ...goodItem, type: 'plugin' }] })
    expect(r.success).toBe(true)
    if (r.success) expect(r.data.items).toEqual([])
  })

  it('mcp é aceito no índice (schema estendido)', () => {
    const r = catalogIndexSchema.safeParse({ version: 1, updatedAt: '2026-01-01', items: [{ ...goodItem, id: 'mcp-item', type: 'mcp' }] })
    expect(r.success).toBe(true)
    if (r.success) expect(r.data.items[0]?.type).toBe('mcp')
  })

  it('índice sem items[] (formato totalmente inesperado) segue rejeitando normalmente', () => {
    const r = catalogIndexSchema.safeParse({ version: 1, updatedAt: '2026-01-01' })
    expect(r.success).toBe(false)
  })
})
