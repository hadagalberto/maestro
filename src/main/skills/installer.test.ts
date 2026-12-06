import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, rmSync, existsSync, readFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { safeRel, installSkill, uninstallSkill } from './installer'

describe('safeRel', () => {
  it('aceita caminhos relativos simples', () => {
    expect(safeRel('a/b.md')).toBe('a/b.md')
    expect(safeRel('SKILL.md')).toBe('SKILL.md')
  })
  it('rejeita path traversal', () => {
    expect(safeRel('../x')).toBeNull()
    expect(safeRel('a/../x')).toBeNull()
    expect(safeRel('a/..')).toBeNull()
  })
  it('rejeita caminho absoluto', () => {
    expect(safeRel('/abs')).toBeNull()
    expect(safeRel('\\abs')).toBeNull()
  })
  it('rejeita drive letter', () => {
    expect(safeRel('C:\\x')).toBeNull()
    expect(safeRel('C:/x')).toBeNull()
  })
  it('rejeita UNC', () => {
    expect(safeRel('\\\\unc\\share')).toBeNull()
    expect(safeRel('//unc/share')).toBeNull()
  })
  it('rejeita byte nulo e segmento vazio', () => {
    expect(safeRel('a\0b')).toBeNull()
    expect(safeRel('a//b')).toBeNull()
  })
})

let root: string
beforeEach(() => { root = mkdtempSync(join(tmpdir(), 'maestro-installer-')) })
afterEach(() => { rmSync(root, { recursive: true, force: true }) })

const withMarker = (body: string) => `${body}\n<!-- managed-by: maestro -->\n`

describe('installSkill', () => {
  it('rejects a destination outside the skills directory and Windows device or stream paths', () => {
    const targetDir = join(root, 'skills')
    mkdirSync(targetDir)
    const files = [{ rel: 'SKILL.md', content: Buffer.from('fixture skill') }]
    expect(() => installSkill({ id: '../sibling', files, targetDir })).toThrow(/inválido/)
    expect(existsSync(join(root, 'sibling'))).toBe(false)
    // Windows reserves device names and uses a colon to name an alternate data stream.
    // https://learn.microsoft.com/windows/win32/fileio/naming-a-file
    for (const rel of ['nested/NUL.txt', 'nested/file.txt:stream', 'nested/.. /file']) {
      expect(safeRel(rel)).toBeNull()
    }
    expect(safeRel('nested/.metadata')).toBe('nested/.metadata')
  })
  it('staging→rename: escreve os arquivos e injeta o marker no SKILL.md', () => {
    const r = installSkill({
      id: 'my-skill',
      targetDir: root,
      files: [
        { rel: 'SKILL.md', content: Buffer.from('---\nname: my-skill\n---\nbody\n') },
        { rel: 'extra.txt', content: Buffer.from('extra') },
      ],
    })
    expect(r.path).toBe(join(root, 'my-skill'))
    expect(existsSync(join(root, 'my-skill', 'SKILL.md'))).toBe(true)
    expect(existsSync(join(root, 'my-skill', 'extra.txt'))).toBe(true)
    const skillMd = readFileSync(join(root, 'my-skill', 'SKILL.md'), 'utf8')
    expect(skillMd).toContain('<!-- managed-by: maestro -->')
    // staging não deve sobrar
    expect(existsSync(join(root, '.maestro-staging-my-skill'))).toBe(false)
  })

  it('não duplica o marker se já presente no conteúdo', () => {
    installSkill({
      id: 'dup',
      targetDir: root,
      files: [{ rel: 'SKILL.md', content: Buffer.from(withMarker('---\nname: dup\n---\nbody')) }],
    })
    const content = readFileSync(join(root, 'dup', 'SKILL.md'), 'utf8')
    expect(content.match(/managed-by: maestro/g)).toHaveLength(1)
  })

  it('recusa sobrescrever skill existente sem marker', () => {
    mkdirSync(join(root, 'foreign'), { recursive: true })
    writeFileSync(join(root, 'foreign', 'SKILL.md'), '---\nname: foreign\n---\nbody\n') // sem marker
    expect(() => installSkill({
      id: 'foreign',
      targetDir: root,
      files: [{ rel: 'SKILL.md', content: Buffer.from('---\nname: foreign\n---\nnovo\n') }],
    })).toThrow(/não gerenciada pelo Maestro/)
    // conteúdo original intocado
    expect(readFileSync(join(root, 'foreign', 'SKILL.md'), 'utf8')).not.toContain('novo')
  })

  it('sobrescreve skill existente COM marker', () => {
    mkdirSync(join(root, 'managed'), { recursive: true })
    writeFileSync(join(root, 'managed', 'SKILL.md'), withMarker('---\nname: managed\n---\nvelho'))
    installSkill({
      id: 'managed',
      targetDir: root,
      files: [{ rel: 'SKILL.md', content: Buffer.from('---\nname: managed\n---\nnovo\n') }],
    })
    expect(readFileSync(join(root, 'managed', 'SKILL.md'), 'utf8')).toContain('novo')
  })

  it('caminho de arquivo perigoso aborta a instalação sem escrever nada no destino', () => {
    expect(() => installSkill({
      id: 'evil',
      targetDir: root,
      files: [{ rel: '../escape.txt', content: Buffer.from('x') }],
    })).toThrow(/inválido/)
    expect(existsSync(join(root, 'evil'))).toBe(false)
    expect(existsSync(join(root, '..', 'escape.txt'))).toBe(false)
  })

  it('cria diretórios aninhados de arquivos extras', () => {
    installSkill({
      id: 'nested',
      targetDir: root,
      files: [
        { rel: 'SKILL.md', content: Buffer.from('---\nname: nested\n---\nbody\n') },
        { rel: 'sub/dir/file.txt', content: Buffer.from('x') },
      ],
    })
    expect(existsSync(join(root, 'nested', 'sub', 'dir', 'file.txt'))).toBe(true)
  })
})

describe('uninstallSkill', () => {
  it('remove o diretório da skill', () => {
    installSkill({ id: 'to-remove', targetDir: root, files: [{ rel: 'SKILL.md', content: Buffer.from('---\nname: x\n---\n') }] })
    expect(existsSync(join(root, 'to-remove'))).toBe(true)
    uninstallSkill(join(root, 'to-remove'))
    expect(existsSync(join(root, 'to-remove'))).toBe(false)
  })
  it('idempotente em diretório inexistente', () => {
    expect(() => uninstallSkill(join(root, 'ghost'))).not.toThrow()
  })
})
