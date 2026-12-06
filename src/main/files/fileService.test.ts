import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { FileService } from './fileService'

const cap = (impl: (args: string[]) => { stdout?: string; code?: number; stderr?: string }) =>
  vi.fn(async (o: { args?: string[] }) => { const r = impl(o.args ?? []); return { stdout: r.stdout ?? '', stderr: r.stderr ?? '', code: r.code ?? 0, signal: null, durationMs: 1 } })
const svc = (c: ReturnType<typeof cap>) => new FileService(c as never, () => '/usr/bin/git')

describe('FileService', () => {
  it('listFiles usa ls-files -z e split por NUL', async () => {
    const c = cap((a) => { if (a.includes('rev-parse')) return { stdout: 'true' }; if (a.includes('ls-files')) return { stdout: 'a.ts\0b.ts\0' }; return {} })
    expect(await svc(c).listFiles('/r')).toEqual(['a.ts', 'b.ts'])
  })
  it('search monta flags (regex/case/word) e parseia', async () => {
    const c = cap((a) => { if (a.includes('rev-parse')) return { stdout: 'true' }; if (a[0] === 'grep') return { stdout: ['a.ts', '1', 'hello\n'].join('\0') }; return {} })
    const r = await svc(c).search('/r', 'hello', { regex: true, caseSensitive: false, wholeWord: true })
    expect(r).toEqual([{ path: 'a.ts', matches: [{ line: 1, text: 'hello' }] }])
    const grepCall = c.mock.calls.find((x) => (x[0] as { args: string[] }).args[0] === 'grep')!
    const args = (grepCall[0] as { args: string[] }).args
    expect(args).toContain('-i'); expect(args).toContain('-w'); expect(args).toContain('-E'); expect(args.slice(-2)).toEqual(['-e', 'hello'])
  })
  it('search regex inválida (exit>1) -> throw', async () => {
    const c = cap((a) => { if (a.includes('rev-parse')) return { stdout: 'true' }; if (a[0] === 'grep') return { code: 2, stderr: 'bad regex' }; return {} })
    await expect(svc(c).search('/r', '(', { regex: true, caseSensitive: false, wholeWord: false })).rejects.toThrow(/bad regex/)
  })
  it('search sem match (exit 1) -> []', async () => {
    const c = cap((a) => { if (a.includes('rev-parse')) return { stdout: 'true' }; if (a[0] === 'grep') return { code: 1 }; return {} })
    expect(await svc(c).search('/r', 'zzz', { regex: false, caseSensitive: false, wholeWord: false })).toEqual([])
  })
  it('reports a Git search failure even when the subprocess supplies no diagnostic', async () => {
    const c = cap((args) => args[0] === 'rev-parse' ? { stdout: 'true' } : { code: 128, stderr: ' \n' })
    await expect(svc(c).search('/r', 'literal', { regex: false, caseSensitive: true, wholeWord: false }))
      .rejects.toThrow('O Git não conseguiu concluir a busca nos arquivos.')
  })
  it('read rejeita path fora do projeto', async () => {
    const c = cap(() => ({}))
    const r = await svc(c).read('/proj', '../../etc/passwd')
    expect(r.content).toContain('fora do projeto')
  })
})

describe('FileService sem Git', () => {
  const files = new FileService(undefined, () => null)
  let root: string

  beforeEach(() => { root = mkdtempSync(join(tmpdir(), 'maestro-no-git-')) })
  afterEach(() => { rmSync(root, { recursive: true, force: true }) })

  it('resolve links internos e rejeita links que saem da raiz', async () => {
    const workspace = join(root, 'workspace')
    const outside = join(root, 'outside')
    const inside = join(workspace, 'inside')
    mkdirSync(inside, { recursive: true })
    mkdirSync(outside)
    writeFileSync(join(inside, 'synthetic.txt'), 'inside')
    writeFileSync(join(outside, 'synthetic.txt'), 'outside')
    symlinkSync(inside, join(workspace, 'internal'), 'junction')
    symlinkSync(outside, join(workspace, 'external'), 'junction')

    // Containment applies to the filesystem target, regardless of the link's location.
    expect((await files.read(workspace, 'internal/synthetic.txt')).content).toBe('inside')
    expect((await files.read(workspace, 'external/synthetic.txt')).content).toBe('caminho fora do projeto')
  })

  it('trunca o preview sem dividir um caractere UTF-8', async () => {
    const prefix = 'a'.repeat(512 * 1024 - 1)
    writeFileSync(join(root, 'large.txt'), `${prefix}é\n`)
    const preview = await files.read(root, 'large.txt')
    // U+00E9 uses two bytes, but only one byte fits the preview budget.
    expect(preview.truncated).toBe(true)
    expect(preview.content.length).toBe(prefix.length)
    expect(preview.content.endsWith('a')).toBe(true)
  })

  it('busca o texto literal sem distinguir maiúsculas em linhas consecutivas', async () => {
    writeFileSync(join(root, 'sample.txt'), 'A.B\na.b\naxb\n')

    // O ponto literal exclui "axb" e cada linha é avaliada independentemente.
    expect(await files.search(root, 'a.b', { regex: false, caseSensitive: false, wholeWord: false })).toEqual([
      { path: 'sample.txt', matches: [{ line: 1, text: 'A.B' }, { line: 2, text: 'a.b' }] },
    ])
  })

  it('aplica palavra inteira a todas as alternativas da expressão', async () => {
    writeFileSync(join(root, 'sample.txt'), 'alphabet\nprebeta\nalpha\nbeta\nAlpha\n')

    // A opção de palavra inteira exige os dois limites para cada alternativa.
    expect(await files.search(root, 'alpha|beta', { regex: true, caseSensitive: true, wholeWord: true })).toEqual([
      { path: 'sample.txt', matches: [{ line: 3, text: 'alpha' }, { line: 4, text: 'beta' }] },
    ])
  })

  it('distingue uma expressão inválida de uma busca válida sem resultados', async () => {
    writeFileSync(join(root, 'sample.txt'), 'a\n\nb\n')

    // Um grupo sem fechamento é inválido e não pode casar com qualquer linha.
    const opts = { regex: true, caseSensitive: true, wholeWord: false }
    await expect(files.search(root, '(', opts)).rejects.toThrow('Expressão regular inválida.')
    await expect(files.search(root, '^z$', opts)).resolves.toEqual([])
  })
})
