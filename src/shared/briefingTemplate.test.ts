import { describe, it, expect } from 'vitest'
import { buildBriefing } from './briefingTemplate'
import { DEFAULT_HARNESS_TABLE } from './harnessTable'

describe('buildBriefing — corte por complexidade (design §6.2)', () => {
  it('complexity <= simples: só os 4 blocos essenciais (Objetivo/Critérios/Verificação/Entregável)', () => {
    const md = buildBriefing({ intake: 'corrigir o botão de checkout', type: 'fix', complexity: 'simples', tags: [] })
    expect(md).toContain('## Objetivo')
    expect(md).toContain('## Critérios de aceite')
    expect(md).toContain('## Verificação')
    expect(md).toContain('## Entregável')
    expect(md).not.toContain('## Contexto')
    expect(md).not.toContain('## Escopo')
    expect(md).not.toContain('## Restrições')
    expect(md).not.toContain('## Não fazer')
  })

  it('trivial também entra no corte mínimo (<= simples)', () => {
    const md = buildBriefing({ intake: 'corrigir typo', type: 'fix', complexity: 'trivial', tags: [] })
    expect(md).not.toContain('## Contexto')
    expect(md).not.toContain('## Não fazer')
  })

  it('complexity >= media: os 8 blocos', () => {
    const md = buildBriefing({ intake: 'adicionar exportação CSV', type: 'feature', complexity: 'media', tags: [] })
    for (const title of ['Contexto', 'Objetivo', 'Escopo', 'Critérios de aceite', 'Restrições', 'Verificação', 'Entregável', 'Não fazer']) {
      expect(md).toContain(`## ${title}`)
    }
  })

  it('complexa e fronteira também usam os 8 blocos', () => {
    for (const complexity of ['complexa', 'fronteira'] as const) {
      const md = buildBriefing({ intake: 'x', type: 'feature', complexity, tags: [] })
      expect(md).toContain('## Contexto')
      expect(md).toContain('## Não fazer')
    }
  })
})

describe('buildBriefing — risco:alto endurece o bloco Não fazer (§6.2)', () => {
  it('risco:alto força o bloco Não fazer mesmo no corte mínimo', () => {
    const md = buildBriefing({ intake: 'corrigir login', type: 'fix', complexity: 'simples', tags: ['risco:alto'] })
    expect(md).toContain('## Não fazer')
    expect(md).toContain('risco:alto')
  })

  it('sem risco:alto, corte mínimo não tem o bloco Não fazer', () => {
    const md = buildBriefing({ intake: 'corrigir botão', type: 'fix', complexity: 'simples', tags: [] })
    expect(md).not.toContain('## Não fazer')
  })

  it('risco:alto exige comando real no bloco Verificação', () => {
    const md = buildBriefing({ intake: 'corrigir auth', type: 'fix', complexity: 'media', tags: ['risco:alto'] })
    const verificacao = md.split('## Verificação')[1].split('## ')[0]
    expect(verificacao).toMatch(/comando REAL/i)
  })
})

describe('buildBriefing — variação por tipo (§6.3, via harness[type].briefingProfile)', () => {
  it('usa o texto de verificação/entregável do tipo quando extras não fornece nada', () => {
    const md = buildBriefing({ intake: 'corrigir bug X', type: 'fix', complexity: 'media', tags: [] })
    expect(md).toContain(DEFAULT_HARNESS_TABLE.fix.briefingProfile.verificacao)
    expect(md).toContain(DEFAULT_HARNESS_TABLE.fix.briefingProfile.entregavel)
    expect(md).toContain(DEFAULT_HARNESS_TABLE.fix.briefingProfile.enfase)
  })

  it('tipos diferentes produzem textos de verificação diferentes', () => {
    const fix = buildBriefing({ intake: 'x', type: 'fix', complexity: 'media', tags: [] })
    const docs = buildBriefing({ intake: 'x', type: 'docs', complexity: 'media', tags: [] })
    expect(fix).not.toBe(docs)
    expect(fix).toContain(DEFAULT_HARNESS_TABLE.fix.briefingProfile.verificacao)
    expect(docs).toContain(DEFAULT_HARNESS_TABLE.docs.briefingProfile.verificacao)
  })

  it('type null (não classificado) cai em texto genérico, sem lançar', () => {
    const md = buildBriefing({ intake: 'algo vago', type: null, complexity: 'media', tags: [] })
    expect(md).toContain('## Objetivo')
    expect(md).toMatch(/cole a saída/i)
  })
})

describe('buildBriefing — extras sobrescrevem o default do tipo', () => {
  it('extras.verificacao substitui o texto padrão do tipo', () => {
    const md = buildBriefing({
      intake: 'x', type: 'fix', complexity: 'media', tags: [],
      extras: { verificacao: ['`npm test -- checkout.spec.ts` verde'] },
    })
    expect(md).toContain('npm test -- checkout.spec.ts')
    expect(md).not.toContain(DEFAULT_HARNESS_TABLE.fix.briefingProfile.verificacao)
  })

  it('extras.criterios substitui o critério genérico', () => {
    const md = buildBriefing({
      intake: 'x', type: 'fix', complexity: 'media', tags: [],
      extras: { criterios: ['Dado A, quando B, então C', 'Dado D, quando E, então F'] },
    })
    expect(md).toContain('Dado A, quando B, então C')
    expect(md).toContain('Dado D, quando E, então F')
  })

  it('objetivo vazio cai em placeholder, nunca fica em branco', () => {
    const md = buildBriefing({ intake: '   ', type: 'fix', complexity: 'media', tags: [] })
    expect(md).toContain('## Objetivo')
    expect(md).toMatch(/objetivo não informado/i)
  })
})

describe('buildBriefing — puro e determinístico', () => {
  it('mesma entrada produz sempre a mesma saída', () => {
    const input = { intake: 'corrigir X', type: 'fix' as const, complexity: 'complexa' as const, tags: ['risco:alto'] as const }
    expect(buildBriefing(input)).toBe(buildBriefing(input))
  })

  it('não muta a tabela harness passada', () => {
    const table = { ...DEFAULT_HARNESS_TABLE }
    buildBriefing({ intake: 'x', type: 'ops', complexity: 'media', tags: [] }, table)
    expect(table).toEqual(DEFAULT_HARNESS_TABLE)
  })
})
