import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import which from 'which'

const git = which.sync('git')

export function runGit(cwd: string, ...args: string[]): string {
  return execFileSync(git, args, {
    cwd,
    env: { ...process.env, GIT_CONFIG_GLOBAL: join(cwd, '.git', 'test-global-config'), GIT_CONFIG_NOSYSTEM: '1' },
    encoding: 'utf8',
    timeout: 10_000,
    maxBuffer: 64 * 1024,
  })
}

export function writeInitialCommit(cwd: string): void {
  const tree = runGit(cwd, 'write-tree').trim()
  const commit = runGit(cwd, '-c', 'user.name=Test Fixture', '-c', 'user.email=fixture@example.invalid',
    'commit-tree', tree, '-m', 'Initial fixture').trim()
  runGit(cwd, 'update-ref', 'HEAD', commit)
}
