import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, rmSync, readFileSync, mkdirSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { seedRoleSkills, ensureRoleSkill, ROLE_SKILL_IDS, ROLE_SKILL_SEEDS } from './roleSeeder'

let home: string
beforeEach(() => { home = mkdtempSync(join(tmpdir(), 'maestro-roleseed-')) })
afterEach(() => { rmSync(home, { recursive: true, force: true }) })

const dirFor = (id: string) => join(home, '.claude', 'skills', id)

describe('seedRoleSkills', () => {
  it('cria as 4 role skills em dir vazio, cada uma com marker', () => {
    seedRoleSkills(home)
    for (const id of Object.values(ROLE_SKILL_IDS)) {
      const p = join(dirFor(id), 'SKILL.md')
      expect(existsSync(p)).toBe(true)
      const content = readFileSync(p, 'utf8')
      expect(content).toContain('<!-- managed-by: maestro -->')
      expect(content).toContain(id)
    }
  })

  it('re-seed: sobrescreve quando o conteúdo difere E tem marker', () => {
    seedRoleSkills(home)
    const id = ROLE_SKILL_IDS.executor
    const p = join(dirFor(id), 'SKILL.md')
    writeFileSync(p, `${ROLE_SKILL_SEEDS[id]}\n<!-- alterado pra forçar diff -->`)
    seedRoleSkills(home)
    expect(readFileSync(p, 'utf8')).toBe(ROLE_SKILL_SEEDS[id])
  })

  it('não toca em arquivo customizado sem o marker', () => {
    const id = ROLE_SKILL_IDS.scout
    mkdirSync(dirFor(id), { recursive: true })
    const custom = '---\nname: custom\n---\ncustomizado pelo usuário, sem marker\n'
    writeFileSync(join(dirFor(id), 'SKILL.md'), custom)
    seedRoleSkills(home)
    expect(readFileSync(join(dirFor(id), 'SKILL.md'), 'utf8')).toBe(custom)
  })

  it('idempotente quando o conteúdo já está atualizado (não re-escreve sem necessidade)', () => {
    seedRoleSkills(home)
    seedRoleSkills(home) // segunda chamada não deve lançar nem alterar conteúdo
    const id = ROLE_SKILL_IDS.reviewer
    expect(readFileSync(join(dirFor(id), 'SKILL.md'), 'utf8')).toBe(ROLE_SKILL_SEEDS[id])
  })
})

describe('ensureRoleSkill', () => {
  it('escreve a seed no installDir do CLI alvo e devolve o id', () => {
    const id = ensureRoleSkill('orchestrator', 'codex', home)
    expect(id).toBe(ROLE_SKILL_IDS.orchestrator)
    const p = join(home, '.codex', 'skills', ROLE_SKILL_IDS.orchestrator, 'SKILL.md')
    expect(existsSync(p)).toBe(true)
    expect(readFileSync(p, 'utf8')).toBe(ROLE_SKILL_SEEDS[ROLE_SKILL_IDS.orchestrator])
  })

  it('respeita customização do usuário (sem marker) também no CLI alvo', () => {
    const dest = join(home, '.gemini', 'skills', ROLE_SKILL_IDS.executor)
    mkdirSync(dest, { recursive: true })
    writeFileSync(join(dest, 'SKILL.md'), 'customizado')
    ensureRoleSkill('executor', 'gemini', home)
    expect(readFileSync(join(dest, 'SKILL.md'), 'utf8')).toBe('customizado')
  })
})
