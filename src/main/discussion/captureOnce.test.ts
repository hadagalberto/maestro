import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { captureOnce, CaptureError } from './captureOnce'

const node = process.execPath // a real, always-present executable

describe('captureOnce', () => {
  it('captura stdout de um processo real', async () => {
    const r = await captureOnce({ command: node, args: ['-e', "process.stdout.write('hello')"], cwd: process.cwd() })
    expect(r.stdout).toBe('hello')
    expect(r.code).toBe(0)
  })
  it('separa stderr de stdout', async () => {
    const r = await captureOnce({ command: node, args: ['-e', "process.stdout.write('OUT');process.stderr.write('ERR')"], cwd: process.cwd() })
    expect(r.stdout).toBe('OUT'); expect(r.stderr).toBe('ERR')
  })
  it.each(['stdout', 'stderr'])('limita bytes capturados de %s', async (stream) => {
    // The ASCII fixture writes 65 bytes to one stream against a 64-byte limit.
    await expect(captureOnce({
      command: node,
      args: ['-e', `process.${stream}.write('x'.repeat(65))`],
      cwd: process.cwd(),
      timeoutMs: 3000,
      maxBytes: 64,
    })).rejects.toMatchObject({ reason: 'overflow' })
  })

  it('rejeita uma captura cujo sinal já foi abortado', async () => {
    // An already canceled request must reject even when the command would succeed.
    await expect(captureOnce({
      command: node,
      args: ['-e', "process.stdout.write('ready')"],
      cwd: process.cwd(),
      timeoutMs: 3000,
      signal: AbortSignal.abort(),
    })).rejects.toMatchObject({ reason: 'aborted' })
  })
  it('timeout mata o processo e rejeita', async () => {
    await expect(captureOnce({ command: node, args: ['-e', 'setTimeout(()=>{}, 60000)'], cwd: process.cwd(), timeoutMs: 300 }))
      .rejects.toMatchObject({ reason: 'timeout' })
  })
  it('abort via signal rejeita aborted', async () => {
    const ac = new AbortController()
    const p = captureOnce({ command: node, args: ['-e', 'setTimeout(()=>{}, 60000)'], cwd: process.cwd(), signal: ac.signal })
    setTimeout(() => ac.abort(), 100)
    await expect(p).rejects.toMatchObject({ reason: 'aborted' })
  })
  it('feeds stdin', async () => {
    const r = await captureOnce({ command: node, args: ['-e', "let d='';process.stdin.on('data',c=>d+=c);process.stdin.on('end',()=>process.stdout.write(d.toUpperCase()))"], cwd: process.cwd(), stdin: 'abc' })
    expect(r.stdout).toBe('ABC')
  })
  it('captures exit status when the child closes stdin before consuming its input', async () => {
    const result = await captureOnce({
      command: node, args: ['-e', 'process.exit(3)'], cwd: process.cwd(),
      stdin: 'x'.repeat(512 * 1024), timeoutMs: 3000,
    })
    // The child declares exit 3 even though it deliberately never reads the pipe.
    expect(result.code).toBe(3)
  })
})

// win32: shims .cmd (CLIs npm) devem resolver via resolveLauncher (cmd.exe /d /s /c)
describe.runIf(process.platform === 'win32')('captureOnce win32 .cmd shim', () => {
  let dir: string
  let oldPath: string | undefined
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'maestro shim-'))
    writeFileSync(join(dir, 'foo.cmd'), '@echo ok %1\r\n')
    oldPath = process.env.PATH
    process.env.PATH = `${dir};${oldPath ?? ''}`
  })
  afterAll(() => {
    process.env.PATH = oldPath
    rmSync(dir, { recursive: true, force: true })
  })
  it('resolve foo (shim .cmd) e captura stdout', async () => {
    const r = await captureOnce({ command: 'foo', args: ['x'], cwd: process.cwd() })
    expect(r.stdout.trim()).toBe('ok x')
    expect(r.code).toBe(0)
  })
  it('keeps a batch argument containing an ampersand and space together', async () => {
    const result = await captureOnce({ command: 'foo', args: ['Rock & Roll'], cwd: process.cwd(), timeoutMs: 3000 })
    // cmd.exe treats an ampersand enclosed in double quotes as literal argument text.
    expect(result.stdout.trim()).toBe('ok "Rock & Roll"')
    expect(result.code).toBe(0)
  })
  it('comando inexistente sai com code != 0 (erro visível, sem crash)', async () => {
    const r = await captureOnce({ command: 'nao-existe-xyz', args: [], cwd: process.cwd() }).catch((e) => e)
    // cmd.exe roda e sai com code != 0 (o resolveLauncher chuta <cmd>.cmd)
    if (r instanceof Error) expect((r as CaptureError).reason).toBe('spawn')
    else expect(r.code).not.toBe(0)
  })
})

// Ensure the named export CaptureError is part of the public API surface (type-only reference).
export type _CaptureErrorRef = typeof CaptureError
