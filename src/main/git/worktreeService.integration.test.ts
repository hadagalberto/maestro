import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname, basename } from 'node:path'
import { execFileSync } from 'node:child_process'
import which from 'which'
import { WorktreeService } from './worktreeService'

const git = which.sync('git', { nothrow: true })
const run = (cwd: string, ...a: string[]) => execFileSync(git!, a, { cwd })

describe.skipIf(!git)('WorktreeService (real repo)', () => {
  let root: string
  let parent: string
  const svc = new WorktreeService()

  beforeAll(() => {
    parent = mkdtempSync(join(tmpdir(), 'maestro-wt-'))
    root = join(parent, 'app')
    // pasta do repo (não o tmpdir em si) para a pasta irmã *-worktrees ficar sob parent
    mkdirSync(root)
    run(root, 'init', '-q')
    run(root, 'config', 'user.email', 't@t')
    run(root, 'config', 'user.name', 'T')
    // worktree add exige commit no HEAD
    writeFileSync(join(root, 'a.txt'), 'hello\n')
    run(root, 'add', 'a.txt')
    run(root, 'commit', '-q', '-m', 'init')
  })

  afterAll(() => {
    try {
      rmSync(parent, { recursive: true, force: true })
    } catch {
      /* ignore */
    }
  })

  it('add cria pasta irmã + branch maestro/..., list enxerga, remove limpo e force', async () => {
    const id = '1a2b3c4d-xxxx-yyyy-zzzz-ffffffffffff'
    const add = await svc.add(root, { id, name: 'Fix Auth' })
    expect(add.ok).toBe(true)
    if (!add.ok) return

    expect(add.branch).toBe('maestro/fix-auth-1a2b3c4d')
    expect(add.path).toBe(
      join(dirname(root), `${basename(root)}-worktrees`, 'fix-auth-1a2b3c4d'),
    )
    expect(existsSync(add.path)).toBe(true)

    // git no Windows devolve paths com `/` e forma longa; o path computado pode
    // ser 8.3 (tmpdir) — comparamos por branch e existência no disco
    const list = await svc.list(root)
    expect(list.some((w) => w.branch === add.branch)).toBe(true)
    expect(
      list.some(
        (w) =>
          w.path.replace(/\\/g, '/').toLowerCase().endsWith(
            `app-worktrees/fix-auth-1a2b3c4d`.toLowerCase(),
          ),
      ),
    ).toBe(true)

    // remove limpo
    expect((await svc.remove(root, add.path)).ok).toBe(true)
    expect(existsSync(add.path)).toBe(false)

    // recria (id novo: o branch do worktree anterior permanece após remove) e suja
    const id2 = '2b3c4d5e-xxxx-yyyy-zzzz-ffffffffffff'
    const add2 = await svc.add(root, { id: id2, name: 'Fix Auth' })
    expect(add2.ok).toBe(true)
    if (!add2.ok) return
    writeFileSync(join(add2.path, 'dirty.txt'), 'dirty\n')

    const fail = await svc.remove(root, add2.path)
    expect(fail.ok).toBe(false)

    const forced = await svc.remove(root, add2.path, true)
    expect(forced.ok).toBe(true)
    expect(existsSync(add2.path)).toBe(false)
  })
})
