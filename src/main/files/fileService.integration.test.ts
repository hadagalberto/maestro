import { describe, it, expect, beforeAll } from 'vitest'
import { mkdtempSync, writeFileSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { runGit } from '../../../test-support/git'
import { FileService } from './fileService'

describe('FileService (real repo)', () => {
  let root: string
  const svc = new FileService()
  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), 'maestro-files-'))
    runGit(root, 'init', '-q')
    mkdirSync(join(root, 'src'))
    writeFileSync(join(root, 'src', 'app.ts'), 'const greet = "hello"\n')
    writeFileSync(join(root, 'keep.md'), '# hello world\n')
    writeFileSync(join(root, 'ignored.txt'), 'hello secret\n')
    writeFileSync(join(root, '.gitignore'), 'ignored.txt\n')
  })
  it('listFiles respeita .gitignore', async () => {
    const files = await svc.listFiles(root)
    expect(files).toContain('src/app.ts'); expect(files).toContain('keep.md'); expect(files).toContain('.gitignore')
    expect(files).not.toContain('ignored.txt')
  })
  it('search acha em arquivos versionados e ignora o .gitignore-ado', async () => {
    const r = await svc.search(root, 'hello', { regex: false, caseSensitive: false, wholeWord: false })
    const paths = r.map((x) => x.path)
    expect(paths).toContain('src/app.ts'); expect(paths).toContain('keep.md')
    expect(paths).not.toContain('ignored.txt')
  })
  it('read devolve conteúdo', async () => {
    const c = await svc.read(root, 'src/app.ts')
    expect(c.content).toContain('greet'); expect(c.binary).toBe(false)
  })
  it('returns a selectable path for Git matches in non-ASCII filenames', async () => {
    writeFileSync(join(root, 'café [1].md'), 'unique: search text\n')
    // git-grep(1) defines -z as verbatim path output without core.quotePath encoding.
    // https://git-scm.com/docs/git-grep#Documentation/git-grep.txt--z
    expect(await svc.search(root, 'unique:', { regex: false, caseSensitive: true, wholeWord: false }))
      .toEqual([{ path: 'café [1].md', matches: [{ line: 1, text: 'unique: search text' }] }])
  })
})
