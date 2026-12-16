import type { FileStatus } from '@shared/git'

export interface BranchInfo { branch: string | null; ahead: number; behind: number }
export interface PorcelainEntry { path: string; x: string; y: string; status: FileStatus; staged: boolean; unstaged: boolean }

export function parseBranchLine(line: string): BranchInfo {
  const body = line.replace(/^## /, '')
  if (body.startsWith('No commits yet on ')) return { branch: body.slice('No commits yet on '.length).trim() || null, ahead: 0, behind: 0 }
  if (body.startsWith('HEAD (no branch)')) return { branch: null, ahead: 0, behind: 0 }
  const branch = body.split('...')[0].split(' ')[0] || null
  const ahead = /ahead (\d+)/.exec(body)?.[1]
  const behind = /behind (\d+)/.exec(body)?.[1]
  return { branch, ahead: ahead ? Number(ahead) : 0, behind: behind ? Number(behind) : 0 }
}

export function parseNumstat(s: string, nul = false): Record<string, { added: number; deleted: number }> {
  const out: Record<string, { added: number; deleted: number }> = Object.create(null)
  const records = s.split(nul ? '\0' : '\n')
  for (let i = 0; i < records.length; i++) {
    const fields = /^(\d+|-)\t(\d+|-)\t([\s\S]*)$/.exec(records[i])
    if (!fields) continue
    const [, a, d, name] = fields
    // diff-format(5): an empty pathname field prefixes the old and new paths of a rename.
    const path = nul && !name ? records[i += 2] : name
    if (!path) continue
    out[path] = { added: a === '-' ? 0 : Number(a), deleted: d === '-' ? 0 : Number(d) }
  }
  return out
}

function codeToStatus(x: string, y: string): FileStatus {
  if (x === '?' && y === '?') return 'untracked'
  if (x === 'U' || y === 'U' || (x === 'A' && y === 'A') || (x === 'D' && y === 'D')) return 'conflicted'
  const c = x !== ' ' && x !== '?' ? x : y
  if (c === 'A') return 'added'
  if (c === 'D') return 'deleted'
  if (c === 'R') return 'renamed'
  return 'modified'
}

export function parsePorcelain(z: string): { branch: BranchInfo; files: PorcelainEntry[] } {
  const tokens = z.split('\0')
  let branch: BranchInfo = { branch: null, ahead: 0, behind: 0 }
  const files: PorcelainEntry[] = []
  let i = 0
  if (tokens[0]?.startsWith('## ')) { branch = parseBranchLine(tokens[0]); i = 1 }
  for (; i < tokens.length; i++) {
    const t = tokens[i]
    if (!t) continue
    const x = t[0]; const y = t[1]; const path = t.slice(3)
    if (x === 'R' || x === 'C' || y === 'R' || y === 'C') i++ // rename/copy has a second pathname token
    // unstaged = Y not space OR untracked (?? has x === '?'); the latter is implied by y !== ' ' but kept explicit for clarity
    files.push({ path, x, y, status: codeToStatus(x, y), staged: x !== ' ' && x !== '?', unstaged: y !== ' ' || x === '?' })
  }
  return { branch, files }
}

/** Entrada de `git worktree list --porcelain`. */
export interface WorktreeInfo { path: string; branch: string | null; head: string | null }

/** Parseia saída de `git worktree list --porcelain` (blocos separados por linha em branco). */
export function parseWorktreeList(out: string): WorktreeInfo[] {
  const blocks = out.replace(/\r\n/g, '\n').split(/\n\n+/)
  const result: WorktreeInfo[] = []
  for (const block of blocks) {
    const lines = block.split('\n').map((l) => l.trimEnd()).filter((l) => l.length > 0)
    if (lines.length === 0) continue
    let path: string | null = null
    let branch: string | null = null
    let head: string | null = null
    let detached = false
    for (const line of lines) {
      if (line.startsWith('worktree ')) path = line.slice('worktree '.length)
      else if (line.startsWith('HEAD ')) head = line.slice('HEAD '.length)
      else if (line.startsWith('branch ')) {
        const ref = line.slice('branch '.length)
        branch = ref.startsWith('refs/heads/') ? ref.slice('refs/heads/'.length) : ref
      } else if (line === 'detached') {
        detached = true
        branch = null
      }
      // locked / prunable / bare: ignorados no shape v1
    }
    if (path == null) continue
    if (detached) branch = null
    result.push({ path, branch, head })
  }
  return result
}
