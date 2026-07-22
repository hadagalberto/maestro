import { basename, dirname, join } from 'node:path'
import which from 'which'
import { captureOnce, type CaptureResult } from '../discussion/captureOnce'
import { parseWorktreeList, type WorktreeInfo } from './parse'
import type { GitResult } from '@shared/git'

export type { WorktreeInfo }

type Capture = (o: {
  command: string
  args?: string[]
  cwd: string
  stdin?: string
  timeoutMs?: number
}) => Promise<CaptureResult>

/** slug de nome de missão: lowercase, [a-z0-9-], máx. 24 chars. */
export function slug(name: string): string {
  const s = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 24)
    .replace(/-+$/, '')
  return s || 'mission'
}

export function worktreeBranch(name: string, id: string): string {
  return `maestro/${slug(name)}-${id.slice(0, 8)}`
}

export function worktreePath(root: string, name: string, id: string): string {
  const id8 = id.slice(0, 8)
  return join(dirname(root), `${basename(root)}-worktrees`, `${slug(name)}-${id8}`)
}

export class WorktreeService {
  private gitPath: string | null = null
  constructor(
    private cap: Capture = captureOnce,
    private resolve: (cmd: string) => string | null = (c) =>
      which.sync(c, { nothrow: true }) as string | null,
  ) {}

  private bin(): string {
    this.gitPath ??= this.resolve('git')
    if (!this.gitPath) throw new Error('git não encontrado no PATH')
    return this.gitPath
  }

  private async run(
    args: string[],
    cwd: string,
    timeoutMs = 30_000,
  ): Promise<CaptureResult> {
    return this.cap({ command: this.bin(), args, cwd, timeoutMs })
  }

  private result(r: CaptureResult): GitResult {
    return r.code === 0 ? { ok: true } : { ok: false, message: (r.stderr || r.stdout).trim() }
  }

  async add(
    root: string,
    m: { id: string; name: string },
  ): Promise<{ ok: true; path: string; branch: string } | { ok: false; message: string }> {
    const branch = worktreeBranch(m.name, m.id)
    const path = worktreePath(root, m.name, m.id)
    const r = await this.run(['worktree', 'add', '-b', branch, path], root, 120_000)
    if (r.code !== 0) return { ok: false, message: (r.stderr || r.stdout).trim() }
    return { ok: true, path, branch }
  }

  async remove(root: string, path: string, force?: boolean): Promise<GitResult> {
    const args = force
      ? ['worktree', 'remove', '--force', path]
      : ['worktree', 'remove', path]
    const r = await this.run(args, root)
    if (r.code !== 0) return this.result(r)
    await this.prune(root)
    return { ok: true }
  }

  async list(root: string): Promise<WorktreeInfo[]> {
    const r = await this.run(['worktree', 'list', '--porcelain'], root)
    if (r.code !== 0) return []
    return parseWorktreeList(r.stdout)
  }

  async prune(root: string): Promise<void> {
    await this.run(['worktree', 'prune'], root)
  }
}
