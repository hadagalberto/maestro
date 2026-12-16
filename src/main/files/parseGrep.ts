import type { SearchFileResult } from '@shared/files'

// Parses `git grep -n` output (no -z): each line `path:line:text` (text may contain ':').
export function parseGrep(out: string, maxPerFile = 200, nul = false): SearchFileResult[] {
  const byPath = new Map<string, SearchFileResult>()
  const record = nul ? /([^\0]+)\0(\d+)\0([^\n]*)\n?/gy : /([^\n]*?):(\d+):([^\n]*)/g
  for (const [, path, lineNumber, body] of out.matchAll(record)) {
    const line = Number(lineNumber)
    const text = body.replace(/\r$/, '')
    let entry = byPath.get(path)
    if (!entry) { entry = { path, matches: [] }; byPath.set(path, entry) }
    if (entry.matches.length < maxPerFile) entry.matches.push({ line, text })
  }
  return [...byPath.values()]
}
