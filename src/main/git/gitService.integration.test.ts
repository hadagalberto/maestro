import { describe, it, expect, beforeAll } from 'vitest'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { runGit, writeInitialCommit } from '../../../test-support/git'
import { GitService } from './gitService'

describe('GitService (real repo)', () => {
  let root: string
  const svc = new GitService()
  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), 'maestro-git-'))
    runGit(root, 'init', '-q')
    writeFileSync(join(root, 'a.txt'), 'hello\n')
  })
  it('lista untracked, stage+commit limpa, diff mostra mudança', async () => {
    let s = await svc.status(root)
    expect(s.isRepo).toBe(true)
    expect(s.unstaged.some((f) => f.path === 'a.txt' && f.status === 'untracked')).toBe(true)

    expect((await svc.stage(root, 'a.txt')).ok).toBe(true)
    expect((await svc.status(root)).staged).toEqual([
      { path: 'a.txt', status: 'added', staged: true, added: 1, deleted: 0 },
    ])
    writeInitialCommit(root)
    s = await svc.status(root)
    expect(s.staged).toHaveLength(0); expect(s.unstaged).toHaveLength(0)

    writeFileSync(join(root, 'a.txt'), 'hello world\n')
    const diff = await svc.diff(root, 'a.txt', false)
    expect(diff).toContain('hello world')
    s = await svc.status(root)
    expect(s.unstaged.find((f) => f.path === 'a.txt')?.added).toBeGreaterThanOrEqual(1)
  })
  it('stages only the literal filename when other files match its Git pathspec', async () => {
    writeFileSync(join(root, 'file[1].txt'), 'literal\n')
    writeFileSync(join(root, 'file1.txt'), 'distinct\n')
    // Git treats [1] as a pattern unless --literal-pathspecs precedes the subcommand.
    // https://git-scm.com/docs/git#Documentation/git.txt---literal-pathspecs
    expect(await svc.stage(root, 'file[1].txt')).toEqual({ ok: true })
    expect(runGit(root, 'diff', '--cached', '--name-only').trim()).toBe('file[1].txt')
    expect(await svc.unstage(root, 'file[1].txt')).toEqual({ ok: true })
    expect(runGit(root, 'diff', '--cached', '--name-only').trim()).toBe('')
  })
})
