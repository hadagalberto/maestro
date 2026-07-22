import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { SkillScanner, parseSkillMd, hasMaestroMarker } from './scanner'

let root: string
beforeEach(() => { root = mkdtempSync(join(tmpdir(), 'maestro-skills-')) })
afterEach(() => { rmSync(root, { recursive: true, force: true }) })

function writeSkill(dir: string, id: string, content: string): void {
  const d = join(dir, id)
  mkdirSync(d, { recursive: true })
  writeFileSync(join(d, 'SKILL.md'), content)
}

const VALID = '---\nname: Foo\ndescription: does foo\nversion: 1.0.0\n---\nbody\n'
const NO_FRONTMATTER = 'just a body, no frontmatter\n'
const INVALID_YAML = '---\nname: [unterminated\n---\nbody\n'

describe('parseSkillMd', () => {
  it('extrai name/description/version do frontmatter válido', () => {
    expect(parseSkillMd(VALID)).toEqual({ name: 'Foo', description: 'does foo', version: '1.0.0' })
  })
  it('null quando não há frontmatter', () => {
    expect(parseSkillMd(NO_FRONTMATTER)).toBeNull()
  })
  it('null quando o YAML é inválido', () => {
    expect(parseSkillMd(INVALID_YAML)).toBeNull()
  })
  it('null quando o frontmatter não é um mapa (ex.: lista/escala)', () => {
    expect(parseSkillMd('---\n- a\n- b\n---\nbody\n')).toBeNull()
  })
})

describe('hasMaestroMarker', () => {
  it('detecta o marker no corpo', () => {
    expect(hasMaestroMarker('foo\n<!-- managed-by: maestro -->\n')).toBe(true)
    expect(hasMaestroMarker('foo bar')).toBe(false)
  })
})

describe('SkillScanner', () => {
  it('dir inexistente → lista vazia (sem erro)', () => {
    const s = new SkillScanner({ home: join(root, 'nope'), projectRoot: () => null })
    expect(s.scan()).toEqual([])
  })

  it('lê skill de escopo user com frontmatter válido', () => {
    writeSkill(join(root, '.claude', 'skills'), 'git-worktrees', VALID)
    const s = new SkillScanner({ home: root, projectRoot: () => null })
    const list = s.scan()
    expect(list).toHaveLength(1)
    expect(list[0]).toMatchObject({ id: 'git-worktrees', name: 'Foo', description: 'does foo', version: '1.0.0' })
    expect(list[0].presences).toEqual([{ cli: 'claude', scope: 'user', path: join(root, '.claude', 'skills', 'git-worktrees', 'SKILL.md'), managedByMaestro: false }])
    expect(list[0].warnings).toBeUndefined()
  })

  it('frontmatter ausente → warnings e name = id', () => {
    writeSkill(join(root, '.claude', 'skills'), 'legacy', NO_FRONTMATTER)
    const s = new SkillScanner({ home: root, projectRoot: () => null })
    const list = s.scan()
    expect(list).toHaveLength(1)
    expect(list[0].name).toBe('legacy')
    expect(list[0].warnings).toEqual(['frontmatter inválido'])
  })

  it('diretório sem SKILL.md é ignorado', () => {
    mkdirSync(join(root, '.claude', 'skills', 'not-a-skill'), { recursive: true })
    writeFileSync(join(root, '.claude', 'skills', 'not-a-skill', 'README.md'), 'x')
    const s = new SkillScanner({ home: root, projectRoot: () => null })
    expect(s.scan()).toEqual([])
  })

  it('escopo project quando projectRoot é fornecido', () => {
    const proj = join(root, 'proj')
    writeSkill(join(proj, '.claude', 'skills'), 'proj-skill', VALID)
    const s = new SkillScanner({ home: root, projectRoot: () => proj })
    const list = s.scan()
    expect(list).toHaveLength(1)
    expect(list[0].presences[0]).toMatchObject({ cli: 'claude', scope: 'project' })
  })

  it('projectRoot null → não varre escopo project (sem crash)', () => {
    writeSkill(join(root, '.claude', 'skills'), 'user-skill', VALID)
    const s = new SkillScanner({ home: root, projectRoot: () => null })
    expect(s.scan()).toHaveLength(1)
  })

  it('dedupe por id (case-fold no win32): mesma skill em user + project → 1 SkillInfo com 2 presences', () => {
    const proj = join(root, 'proj')
    writeSkill(join(root, '.claude', 'skills'), 'shared-skill', VALID)
    writeSkill(join(proj, '.claude', 'skills'), 'shared-skill', VALID)
    const s = new SkillScanner({ home: root, projectRoot: () => proj })
    const list = s.scan()
    expect(list).toHaveLength(1)
    expect(list[0].presences).toHaveLength(2)
    const scopes = list[0].presences.map((p) => p.scope).sort()
    expect(scopes).toEqual(['project', 'user'])
  })

  it('plugin: escopo recursivo encontra SKILL.md aninhado e ignora node_modules', () => {
    writeSkill(join(root, '.claude', 'plugins', 'some-plugin', 'skills'), 'nested-skill', VALID)
    // pasta node_modules com um SKILL.md dentro nunca deve aparecer
    writeSkill(join(root, '.claude', 'plugins', 'node_modules', 'pkg'), 'should-be-ignored', VALID)
    const s = new SkillScanner({ home: root, projectRoot: () => null })
    const list = s.scan()
    const ids = list.map((l) => l.id)
    expect(ids).toContain('nested-skill')
    expect(ids).not.toContain('should-be-ignored')
    expect(list.find((l) => l.id === 'nested-skill')?.presences[0]).toMatchObject({ cli: 'claude', scope: 'plugin' })
  })

  it('plugin: respeita depth cap (>6 níveis não é varrido)', () => {
    // 8 níveis de profundidade abaixo de plugins/ — acima do cap de 6
    const deep = join(root, '.claude', 'plugins', 'a', 'b', 'c', 'd', 'e', 'f', 'g', 'h')
    writeSkill(deep, 'too-deep', VALID)
    const s = new SkillScanner({ home: root, projectRoot: () => null })
    expect(s.scan().map((l) => l.id)).not.toContain('too-deep')
  })

  it('presences multi-CLI: mesmo id em claude e codex agrega num único SkillInfo', () => {
    writeSkill(join(root, '.claude', 'skills'), 'cross-cli', VALID)
    writeSkill(join(root, '.codex', 'skills'), 'cross-cli', VALID)
    const s = new SkillScanner({ home: root, projectRoot: () => null })
    const list = s.scan()
    expect(list).toHaveLength(1)
    const clis = list[0].presences.map((p) => p.cli).sort()
    expect(clis).toEqual(['claude', 'codex'])
  })

  it('managedByMaestro true quando o SKILL.md tem o marker', () => {
    writeSkill(join(root, '.claude', 'skills'), 'managed', `${VALID}<!-- managed-by: maestro -->\n`)
    const s = new SkillScanner({ home: root, projectRoot: () => null })
    expect(s.scan()[0].presences[0].managedByMaestro).toBe(true)
  })
})
