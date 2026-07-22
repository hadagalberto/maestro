import { describe, it, expect, vi } from 'vitest'
import { dirname, basename, join } from 'node:path'
import {
  WorktreeService,
  slug,
  worktreeBranch,
  worktreePath,
} from './worktreeService'

const cap = (
  impl: (
    args: string[],
    o: { cwd: string; timeoutMs?: number },
  ) => { stdout?: string; stderr?: string; code?: number },
) =>
  vi.fn(async (o: { args?: string[]; cwd: string; timeoutMs?: number }) => {
    const r = impl(o.args ?? [], o)
    return {
      stdout: r.stdout ?? '',
      stderr: r.stderr ?? '',
      code: r.code ?? 0,
      signal: null,
      durationMs: 1,
    }
  })

const svc = (capFn: ReturnType<typeof cap>) =>
  new WorktreeService(capFn as never, () => '/usr/bin/git')

describe('slug / branch / path', () => {
  it('slug: lowercase, [a-z0-9-], máx. 24', () => {
    expect(slug('Fix Auth Flow!')).toBe('fix-auth-flow')
    expect(slug('A'.repeat(40))).toHaveLength(24)
    expect(slug('---')).toBe('mission')
    expect(slug('Olá Mundo')).toBe('ol-mundo')
  })

  it('branch e path determinísticos (pasta irmã)', () => {
    const id = '1a2b3c4d-xxxx-yyyy-zzzz-ffffffffffff'
    expect(worktreeBranch('Fix Auth', id)).toBe('maestro/fix-auth-1a2b3c4d')
    const root = join('/repos', 'app')
    expect(worktreePath(root, 'Fix Auth', id)).toBe(
      join(dirname(root), `${basename(root)}-worktrees`, 'fix-auth-1a2b3c4d'),
    )
  })
})

describe('WorktreeService', () => {
  it('add monta args -b + path e timeout 120s', async () => {
    const c = cap(() => ({ code: 0 }))
    const id = 'abcdef12-0000-0000-0000-000000000000'
    const root = '/repos/app'
    const r = await svc(c).add(root, { id, name: 'Fix Auth' })
    expect(r).toEqual({
      ok: true,
      path: join('/repos', 'app-worktrees', 'fix-auth-abcdef12'),
      branch: 'maestro/fix-auth-abcdef12',
    })
    expect(c).toHaveBeenCalledWith(
      expect.objectContaining({
        command: '/usr/bin/git',
        cwd: root,
        timeoutMs: 120_000,
        args: [
          'worktree',
          'add',
          '-b',
          'maestro/fix-auth-abcdef12',
          join('/repos', 'app-worktrees', 'fix-auth-abcdef12'),
        ],
      }),
    )
  })

  it('add falho -> ok:false com stderr', async () => {
    const c = cap(() => ({ code: 128, stderr: 'fatal: already exists' }))
    const r = await svc(c).add('/r', { id: '12345678-x', name: 'x' })
    expect(r).toEqual({ ok: false, message: 'fatal: already exists' })
  })

  it('remove limpo monta args e chama prune', async () => {
    const calls: string[][] = []
    const c = cap((args) => {
      calls.push(args)
      return { code: 0 }
    })
    const r = await svc(c).remove('/r', '/wt/path')
    expect(r).toEqual({ ok: true })
    expect(calls[0]).toEqual(['worktree', 'remove', '/wt/path'])
    expect(calls[1]).toEqual(['worktree', 'prune'])
  })

  it('remove --force quando pedido', async () => {
    const c = cap(() => ({ code: 0 }))
    await svc(c).remove('/r', '/wt', true)
    expect(c).toHaveBeenCalledWith(
      expect.objectContaining({ args: ['worktree', 'remove', '--force', '/wt'] }),
    )
  })

  it('remove falho -> ok:false com stderr (sem prune)', async () => {
    const calls: string[][] = []
    const c = cap((args) => {
      calls.push(args)
      return { code: 1, stderr: 'contains modified or untracked files' }
    })
    const r = await svc(c).remove('/r', '/wt')
    expect(r).toEqual({ ok: false, message: 'contains modified or untracked files' })
    expect(calls).toEqual([['worktree', 'remove', '/wt']])
  })

  it('list parseia porcelain via capture', async () => {
    const porcelain = [
      'worktree /repos/app',
      'HEAD abc',
      'branch refs/heads/main',
      '',
      'worktree /repos/app-worktrees/fix-1a2b3c4d',
      'HEAD def',
      'branch refs/heads/maestro/fix-1a2b3c4d',
      '',
    ].join('\n')
    const c = cap((args) =>
      args.includes('--porcelain') ? { stdout: porcelain } : {},
    )
    const list = await svc(c).list('/repos/app')
    expect(list).toEqual([
      { path: '/repos/app', branch: 'main', head: 'abc' },
      {
        path: '/repos/app-worktrees/fix-1a2b3c4d',
        branch: 'maestro/fix-1a2b3c4d',
        head: 'def',
      },
    ])
  })

  it('prune monta args', async () => {
    const c = cap(() => ({ code: 0 }))
    await svc(c).prune('/r')
    expect(c).toHaveBeenCalledWith(
      expect.objectContaining({ args: ['worktree', 'prune'], cwd: '/r' }),
    )
  })

  it('git ausente -> erro claro', async () => {
    const s = new WorktreeService(cap(() => ({})) as never, () => null)
    await expect(s.add('/r', { id: '1', name: 'x' })).rejects.toThrow(/git/)
  })
})
