import { execFile, spawn } from 'node:child_process'
import { StringDecoder } from 'node:string_decoder'
import stripAnsi from 'strip-ansi'
import which from 'which'
import { resolveLauncher, type Launcher } from '../pty/resolveLauncher'

// win32: shims .cmd de CLIs npm (claude, codex…) falham no spawn com shell:false
// (EINVAL/ENOENT em Node >= 20). Executáveis .exe continuam spawnados direto —
// envolver .exe em cmd.exe corromperia args com metacaracteres/caminhos com
// espaço (o /s do cmd strippa as aspas externas). Só o que NÃO é .exe passa
// pelo resolveLauncher (%ComSpec% /d /s /c <shim.cmd>), caminho provado no PTY.
function winLauncher(command: string, args: string[]): Launcher {
  const found = (which.sync(command, { all: true, nothrow: true }) as string[] | null) ?? []
  const exe = found.find((p) => p.toLowerCase().endsWith('.exe'))
  if (exe) return { file: exe, args }
  return resolveLauncher(command, args)
}

export interface CaptureOpts {
  command: string; args?: string[]; cwd: string
  env?: Record<string, string>
  stdin?: string
  timeoutMs?: number
  signal?: AbortSignal
  maxBytes?: number
  stripEscapes?: boolean
}
export interface CaptureResult { stdout: string; stderr: string; code: number | null; signal: NodeJS.Signals | null; durationMs: number }
export class CaptureError extends Error {
  constructor(public reason: 'aborted' | 'timeout' | 'spawn' | 'overflow', msg: string) { super(msg); this.name = 'CaptureError' }
}

export function captureOnce(o: CaptureOpts): Promise<CaptureResult> {
  if (o.signal?.aborted) return Promise.reject(new CaptureError('aborted', 'capture aborted'))
  const t0 = Date.now()
  const timeoutMs = o.timeoutMs ?? 120_000
  const maxBytes = o.maxBytes ?? 25 * 1024 * 1024
  const win = process.platform === 'win32'
  const timeoutSig = AbortSignal.timeout(timeoutMs)
  const combined = o.signal ? AbortSignal.any([o.signal, timeoutSig]) : timeoutSig

  let launcher: Launcher
  try {
    launcher = win ? winLauncher(o.command, o.args ?? []) : { file: o.command, args: o.args ?? [] }
  } catch (e) {
    return Promise.reject(new CaptureError('spawn', (e as Error).message))
  }

  return new Promise<CaptureResult>((resolve, reject) => {
    const child = spawn(launcher.file, launcher.args, {
      cwd: o.cwd, env: { ...process.env, ...(o.env ?? {}) },
      windowsHide: true, windowsVerbatimArguments: launcher.windowsVerbatimArguments,
      stdio: ['pipe', 'pipe', 'pipe'], detached: !win, shell: false,
    })
    let exited = false, settled = false
    let stdoutBytes = 0, stderrBytes = 0
    const outDec = new StringDecoder('utf8'), errDec = new StringDecoder('utf8')
    const out: string[] = [], err: string[] = []

    const treeKill = () => {
      if (child.pid == null) return
      if (win) {
        if (exited) return
        execFile('taskkill', ['/PID', String(child.pid), '/T', '/F'], {
          windowsHide: true, timeout: 5000, maxBuffer: 16 * 1024,
        }, (error) => { if (error && !exited) child.kill() })
      } else {
        const group = -child.pid
        try { process.kill(group, 'SIGTERM') } catch { return }
        setTimeout(() => { try { process.kill(group, 'SIGKILL') } catch { /* already gone */ } }, 2000).unref()
      }
    }
    const cleanup = () => combined.removeEventListener('abort', onAbort)
    const fail = (reason: CaptureError['reason'], msg: string) => { if (settled) return; settled = true; cleanup(); treeKill(); reject(new CaptureError(reason, msg)) }
    function onAbort() { const aborted = o.signal?.aborted ?? false; fail(aborted ? 'aborted' : 'timeout', aborted ? 'capture aborted' : `timed out after ${timeoutMs}ms`) }
    combined.addEventListener('abort', onAbort, { once: true })

    child.on('error', (e) => fail('spawn', e.message))
    child.stdin.on('error', (e: NodeJS.ErrnoException) => {
      if (e.code !== 'EPIPE' && e.code !== 'EOF') fail('spawn', e.message)
    })
    child.stdout.on('data', (c: Buffer) => {
      if (settled) return
      stdoutBytes += c.length
      if (stdoutBytes > maxBytes) return fail('overflow', `stdout > ${maxBytes} bytes`)
      out.push(outDec.write(c))
    })
    child.stderr.on('data', (c: Buffer) => {
      if (settled) return
      stderrBytes += c.length
      if (stderrBytes > maxBytes) return fail('overflow', `stderr > ${maxBytes} bytes`)
      err.push(errDec.write(c))
    })
    child.on('exit', () => { exited = true })
    child.on('close', (code, sig) => {
      if (settled) return; settled = true; cleanup()
      out.push(outDec.end()); err.push(errDec.end())
      let stdout = out.join(''), stderr = err.join('')
      if (o.stripEscapes ?? true) { stdout = stripAnsi(stdout); stderr = stripAnsi(stderr) }
      resolve({ stdout, stderr, code, signal: sig, durationMs: Date.now() - t0 })
    })

    if (o.stdin != null) child.stdin.end(o.stdin); else child.stdin.end()
  })
}
