// Valida o índice bundled do marketplace (resources/registry/index.json) — o mesmo arquivo
// que loadBundledRegistryIndex() carrega em produção (src/main/index.ts) e que o
// electron-builder empacota via extraResources. Falhas aqui pegam erro de schema, id
// duplicado, arquivo referenciado ausente ou sha256 divergente ANTES do build.

import { describe, it, expect } from 'vitest'
import { existsSync, readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { catalogIndexSchema, recipeInputSchema } from '@shared/schemas'

const REGISTRY_ROOT = join(__dirname, '../../../resources/registry')
const raw = readFileSync(join(REGISTRY_ROOT, 'index.json'), 'utf8')
const data: unknown = JSON.parse(raw)

describe('resources/registry/index.json — schema', () => {
  it('valida contra catalogIndexSchema', () => {
    const parsed = catalogIndexSchema.safeParse(data)
    if (!parsed.success) throw new Error(parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '))
    expect(parsed.data.items.length).toBeGreaterThan(0)
  })
})

describe('resources/registry/index.json — invariantes', () => {
  const parsed = catalogIndexSchema.parse(data)
  const items = parsed.items

  it('ids são únicos', () => {
    const ids = items.map((it) => it.id)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('todo item declara ao menos 1 cli compatível', () => {
    for (const it of items) expect(it.clis.length).toBeGreaterThan(0)
  })

  it('cada arquivo declarado em files[] existe em <dir>/<file>', () => {
    for (const it of items) {
      for (const rel of it.files) {
        const abs = join(REGISTRY_ROOT, it.dir, rel)
        expect(existsSync(abs), `${it.id}: arquivo ausente em ${it.dir}/${rel}`).toBe(true)
      }
    }
  })

  it('sha256 declarado (quando presente) bate com o conteúdo real do arquivo', () => {
    for (const it of items) {
      if (!it.sha256) continue
      for (const [rel, expected] of Object.entries(it.sha256)) {
        const abs = join(REGISTRY_ROOT, it.dir, rel)
        const actual = createHash('sha256').update(readFileSync(abs)).digest('hex')
        expect(actual, `${it.id}: sha256 divergente para ${rel}`).toBe(expected)
      }
    }
  })

  it('agent tem exatamente 1 arquivo .md; hook/recipe têm exatamente 1 arquivo .json', () => {
    for (const it of items) {
      if (it.type === 'agent') {
        expect(it.files.filter((f) => f.toLowerCase().endsWith('.md'))).toHaveLength(1)
      }
      if (it.type === 'hook' || it.type === 'recipe') {
        expect(it.files.filter((f) => f.toLowerCase().endsWith('.json'))).toHaveLength(1)
      }
      if (it.type === 'skill') {
        expect(it.files).toContain('SKILL.md')
      }
    }
  })

  // F8 (Harness automático §7.1) — recipe.json de todo item bundled precisa satisfazer o
  // MESMO schema que o RecipesStore aceita (recipeInputSchema) — se falhar aqui, install
  // falharia em runtime com "definição inválida" (ver installByType.ts:pickRecipeDefInput).
  it('recipe.json de cada item type=recipe valida contra recipeInputSchema', () => {
    for (const it of items) {
      if (it.type !== 'recipe') continue
      const abs = join(REGISTRY_ROOT, it.dir, 'recipe.json')
      const raw: unknown = JSON.parse(readFileSync(abs, 'utf8'))
      const parsed = recipeInputSchema.safeParse(raw)
      expect(parsed.success, `${it.id}: recipe.json inválido — ${parsed.success ? '' : parsed.error.issues[0]?.message}`).toBe(true)
    }
  })

  it('agent/hook só declaram clis com suporte conhecido (claude)', () => {
    // agentsDir/hook settings só existem para claude hoje (cliAdapters.ts) — declarar
    // codex/gemini aqui faria o install falhar em runtime com mensagem "não é suportada".
    for (const it of items) {
      if (it.type === 'agent' || it.type === 'hook') expect(it.clis).toEqual(['claude'])
    }
  })
})
