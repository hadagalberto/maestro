import which from 'which'
import { constants } from 'node:fs'
import { open, readdir, realpath } from 'node:fs/promises'
import { isAbsolute, join, relative, resolve, sep } from 'node:path'
import { StringDecoder } from 'node:string_decoder'
import { captureOnce, type CaptureResult } from '../discussion/captureOnce'
import { parseGrep } from './parseGrep'
import { readBoundedFile } from './readBoundedFile'
import { matchLines, RegexMatcher } from './searchMatches'
import type { SearchFileResult, SearchOptions, FileContent } from '@shared/files'

type Capture = (o: { command: string; args?: string[]; cwd: string; timeoutMs?: number; stripEscapes?: boolean }) => Promise<CaptureResult>
const SKIP = new Set(['node_modules', '.git', 'dist', 'out', 'release', '.planning'])
const MAX_FILES = 20_000
const MAX_BYTES = 512 * 1024

function outside(root: string, file: string): boolean {
  const rel = relative(root, file)
  return rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel)
}

export class FileService {
  private gitPath: string | null | undefined
  constructor(private cap: Capture = captureOnce, private resolve: (c: string) => string | null = (c) => (which.sync(c, { nothrow: true }) as string | null)) {}
  private git(): string | null { if (this.gitPath === undefined) this.gitPath = this.resolve('git'); return this.gitPath }

  private async isRepo(root: string): Promise<boolean> {
    const g = this.git(); if (!g) return false
    try { const r = await this.cap({ command: g, args: ['rev-parse', '--is-inside-work-tree'], cwd: root }); return r.code === 0 && r.stdout.trim() === 'true' } catch { return false }
  }

  async listFiles(root: string): Promise<string[]> {
    if (await this.isRepo(root)) {
      const r = await this.cap({ command: this.git()!, args: ['ls-files', '--cached', '--others', '--exclude-standard', '-z'], cwd: root, stripEscapes: false })
      return r.stdout.split('\0').filter(Boolean).slice(0, MAX_FILES)
    }
    return this.walk(root)
  }

  private async walk(root: string): Promise<string[]> {
    const out: string[] = []
    const rec = async (dir: string) => {
      if (out.length >= MAX_FILES) return
      let entries: import('node:fs').Dirent[]
      try { entries = await readdir(dir, { withFileTypes: true }) } catch { return }
      for (const e of entries) {
        if (out.length >= MAX_FILES) return
        if (e.name.startsWith('.git')) continue
        const full = join(dir, e.name)
        if (e.isDirectory()) { if (!SKIP.has(e.name)) await rec(full) }
        else if (e.isFile()) out.push(relative(root, full).split(sep).join('/'))
      }
    }
    await rec(root)
    return out
  }

  async search(root: string, query: string, opts: SearchOptions): Promise<SearchFileResult[]> {
    if (!query) return []
    if (await this.isRepo(root)) {
      const args = ['grep', '-n', '-z', '-I', '--no-color', '--untracked']
      if (!opts.caseSensitive) args.push('-i')
      if (opts.wholeWord) args.push('-w')
      args.push(opts.regex ? '-E' : '-F', '-e', query)
      const r = await this.cap({ command: this.git()!, args, cwd: root, stripEscapes: false })
      // git grep exit: 0 = matches, 1 = no matches, >1 = error (e.g. bad regex)
      if (r.code === 1) return []
      if (r.code !== 0) throw new Error(r.stderr.trim() || 'O Git não conseguiu concluir a busca nos arquivos.')
      return parseGrep(r.stdout, 200, true).slice(0, 50)
    }
    return this.walkSearch(root, query, opts)
  }

  private async walkSearch(root: string, query: string, opts: SearchOptions): Promise<SearchFileResult[]> {
    const re = this.toRegExp(query, opts)
    const files = await this.walk(root)
    const results: SearchFileResult[] = []
    const deadline = opts.regex ? AbortSignal.timeout(10_000) : null
    const matcher = deadline ? new RegexMatcher(re, deadline) : null
    try {
      for (const f of files) {
        if (results.length >= 50) break
        let content: string
        try { content = (await readBoundedFile(join(root, f), MAX_BYTES)).toString('utf8') } catch { continue }
        if (content.includes('\0')) continue
        const matches = matcher ? await matcher.match(content) : matchLines(content, re)
        if (matches.length) results.push({ path: f, matches })
      }
    } catch (error) {
      if (deadline?.aborted) throw new Error('A busca excedeu o tempo limite. Tente uma expressão mais específica.')
      throw error
    } finally { await matcher?.close() }
    return results
  }
  private toRegExp(query: string, opts: SearchOptions): RegExp {
    let src = opts.regex ? query : query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    if (opts.wholeWord) src = `\\b(?:${src})\\b`
    try { return new RegExp(src, opts.caseSensitive ? '' : 'i') }
    catch { throw new Error('Expressão regular inválida. Confira a sintaxe e tente novamente.') }
  }

  async read(root: string, relPath: string): Promise<FileContent> {
    const base = resolve(root)
    const full = resolve(base, relPath)
    const denied = { path: relPath, content: 'caminho fora do projeto', truncated: false, binary: false }
    if (outside(base, full)) return denied
    let buf: Buffer
    try {
      const [rootPath, filePath] = await Promise.all([realpath(base), realpath(full)])
      if (outside(rootPath, filePath)) return denied
      const file = await open(filePath, constants.O_RDONLY | (constants.O_NONBLOCK ?? 0) | (constants.O_NOFOLLOW ?? 0))
      try {
        if (!(await file.stat()).isFile()) throw new Error('não é um arquivo regular')
        const preview = Buffer.alloc(MAX_BYTES + 1)
        let length = 0
        while (length < preview.length) {
          const { bytesRead } = await file.read(preview, length, preview.length - length, length)
          if (bytesRead === 0) break
          length += bytesRead
        }
        buf = preview.subarray(0, length)
      } finally { await file.close() }
    } catch (e) { return { path: relPath, content: `erro: ${(e as Error).message}`, truncated: false, binary: false } }
    const head = buf.subarray(0, 8192)
    if (head.includes(0)) return { path: relPath, content: '', truncated: false, binary: true }
    const truncated = buf.length > MAX_BYTES
    const content = truncated ? new StringDecoder('utf8').write(buf.subarray(0, MAX_BYTES)) : buf.toString('utf8')
    return { path: relPath, content, truncated, binary: false }
  }
}
