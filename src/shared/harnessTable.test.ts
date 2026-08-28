import { describe, it, expect } from 'vitest'
import { BUILTIN_HARNESS, DEFAULT_HARNESS_TABLE, effectiveHarness, tierModel, MODEL_TIERS } from './harnessTable'
import { TASK_TYPES } from './taskTypes'
import type { HarnessEntry } from './harnessTable'

describe('DEFAULT_HARNESS_TABLE', () => {
  it('design usa skill mst-awwwards-inspiration e tier forte', () => {
    expect(DEFAULT_HARNESS_TABLE.design.tier).toBe('forte')
    expect(DEFAULT_HARNESS_TABLE.design.skills).toContain('mst-awwwards-inspiration')
    expect(DEFAULT_HARNESS_TABLE.design.briefingProfile.enfase).toMatch(/Awwwards|inspirar/i)
  })

  it('tem exatamente as 9 entradas do design, uma por tipo', () => {
    expect(Object.keys(DEFAULT_HARNESS_TABLE).sort()).toEqual([...TASK_TYPES].sort())
    for (const type of TASK_TYPES) {
      expect(DEFAULT_HARNESS_TABLE[type].type).toBe(type)
    }
  })

  it('BUILTIN_HARNESS.version é 1 e entries é a mesma tabela', () => {
    expect(BUILTIN_HARNESS.version).toBe(1)
    expect(BUILTIN_HARNESS.entries).toBe(DEFAULT_HARNESS_TABLE)
  })

  it('cada tier está em MODEL_TIERS e cada effort floor/ceil respeita a ordem da escala', () => {
    const ORDER = ['minimal', 'low', 'medium', 'high', 'xhigh']
    for (const type of TASK_TYPES) {
      const e = DEFAULT_HARNESS_TABLE[type]
      expect(MODEL_TIERS).toContain(e.tier)
      expect(ORDER.indexOf(e.effortFloor)).toBeLessThanOrEqual(ORDER.indexOf(e.effortCeil))
    }
  })

  it('roles sugeridos batem com o racional do design (investigate=scout, review=reviewer, resto=executor)', () => {
    expect(DEFAULT_HARNESS_TABLE.investigate.role).toBe('scout')
    expect(DEFAULT_HARNESS_TABLE.review.role).toBe('reviewer')
    for (const type of TASK_TYPES) {
      if (type === 'investigate' || type === 'review') continue
      expect(DEFAULT_HARNESS_TABLE[type].role).toBe('executor')
    }
  })

  it('review e fix têm teto xhigh (achar problema sutil / bug sem reprodução não pode ser barato)', () => {
    expect(DEFAULT_HARNESS_TABLE.review.effortCeil).toBe('xhigh')
    expect(DEFAULT_HARNESS_TABLE.fix.effortCeil).toBe('xhigh')
  })

  it('test/docs/ops começam em tier barato', () => {
    expect(DEFAULT_HARNESS_TABLE.test.tier).toBe('barato')
    expect(DEFAULT_HARNESS_TABLE.docs.tier).toBe('barato')
    expect(DEFAULT_HARNESS_TABLE.ops.tier).toBe('barato')
  })
})

describe('tierModel', () => {
  it('sem settings.modelTiers → undefined (cadeia atual assume, retrocompat total)', () => {
    expect(tierModel('claude', 'forte')).toBeUndefined()
  })

  it('resolve por cli + tier quando configurado', () => {
    const tiers = { claude: { barato: 'haiku', forte: 'opus' } }
    expect(tierModel('claude', 'forte', tiers)).toBe('opus')
    expect(tierModel('claude', 'barato', tiers)).toBe('haiku')
  })

  it('cli sem entrada ou tier ausente → undefined', () => {
    const tiers = { claude: { forte: 'opus' } }
    expect(tierModel('codex', 'forte', tiers)).toBeUndefined()
    expect(tierModel('claude', 'medio', tiers)).toBeUndefined()
  })
})

describe('effectiveHarness', () => {
  it('sem override → devolve a tabela builtin (identidade)', () => {
    expect(effectiveHarness()).toBe(DEFAULT_HARNESS_TABLE)
  })

  it('override parcial muda só os campos declarados, resto do tipo permanece', () => {
    const eff = effectiveHarness({ docs: { tier: 'forte' } })
    expect(eff.docs.tier).toBe('forte')
    expect(eff.docs.role).toBe(DEFAULT_HARNESS_TABLE.docs.role)
    expect(eff.docs.skills).toEqual(DEFAULT_HARNESS_TABLE.docs.skills)
    // outros tipos intocados
    expect(eff.fix).toEqual(DEFAULT_HARNESS_TABLE.fix)
  })

  it('não muta a tabela builtin original', () => {
    effectiveHarness({ ops: { tier: 'forte' } })
    expect(DEFAULT_HARNESS_TABLE.ops.tier).toBe('barato')
  })

  it('tier/effort fora do enum é ignorado, cai no builtin (config podre não quebra o app)', () => {
    const eff = effectiveHarness({
      fix: { tier: 'inexistente' as unknown as HarnessEntry['tier'], effortFloor: 'lixo' as unknown as HarnessEntry['effortFloor'] },
    })
    expect(eff.fix.tier).toBe(DEFAULT_HARNESS_TABLE.fix.tier)
    expect(eff.fix.effortFloor).toBe(DEFAULT_HARNESS_TABLE.fix.effortFloor)
  })

  it('chave de tipo desconhecida no override é ignorada', () => {
    const eff = effectiveHarness({ ['nao-existe' as unknown as keyof typeof DEFAULT_HARNESS_TABLE]: { tier: 'forte' } })
    expect(eff).toEqual(DEFAULT_HARNESS_TABLE)
  })

  it('nenhum builtin fixa cli/model — sem override o CLI é o do agente', () => {
    for (const t of TASK_TYPES) {
      expect(DEFAULT_HARNESS_TABLE[t].cli).toBeUndefined()
      expect(DEFAULT_HARNESS_TABLE[t].model).toBeUndefined()
    }
  })

  it('override de cli/model é aplicado por tipo', () => {
    const eff = effectiveHarness({ design: { cli: 'codex', model: 'gpt-5.1-codex' } })
    expect(eff.design.cli).toBe('codex')
    expect(eff.design.model).toBe('gpt-5.1-codex')
    expect(eff.fix.cli).toBeUndefined()
  })

  it('cli fora de KNOWN_CLIS é ignorado (config podre não quebra o app)', () => {
    const eff = effectiveHarness({ fix: { cli: 'meu-cli' as unknown as HarnessEntry['cli'] } })
    expect(eff.fix.cli).toBeUndefined()
  })

  it('model vazio conta como "não fixado" (campo limpo na UI volta ao tier)', () => {
    const eff = effectiveHarness({ fix: { model: '' } })
    expect(eff.fix.model).toBeUndefined()
  })

  it('briefingProfile faz merge raso (campo a campo), não substitui o objeto inteiro', () => {
    const eff = effectiveHarness({ fix: { briefingProfile: { verificacao: 'novo texto' } } })
    expect(eff.fix.briefingProfile.verificacao).toBe('novo texto')
    expect(eff.fix.briefingProfile.entregavel).toBe(DEFAULT_HARNESS_TABLE.fix.briefingProfile.entregavel)
  })
})
