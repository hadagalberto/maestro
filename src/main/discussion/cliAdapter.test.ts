import { describe, it, expect, vi } from 'vitest'

vi.mock('./captureOnce', () => ({ captureOnce: vi.fn(), CaptureError: class extends Error { constructor(public reason: string, m: string) { super(m) } } }))
import { captureOnce } from './captureOnce'
import { CliAdapter } from './cliAdapter'
import type { ProfileEntry } from '@shared/types'

const profiles: Record<string, ProfileEntry> = {
  claude: { command: 'claude', discuss: { argsTemplate: ['-p', '{{prompt}}'] } },
  withStdin: { command: 'foo', discuss: { argsTemplate: [], stdin: true } },
  withSysTpl: { command: 'claude', discuss: { argsTemplate: ['-p', '{{prompt}}'], systemArgsTemplate: ['--append-system-prompt', '{{system}}'] } },
  brokenSysTpl: { command: 'claude', discuss: { argsTemplate: ['-p', '{{prompt}}'], systemArgsTemplate: ['--append-system-prompt'] } },
  sysStdin: { command: 'claude', discuss: { argsTemplate: ['-p'], stdin: true, systemArgsTemplate: ['--append-system-prompt', '{{system}}'] } },
}

async function drain(it: AsyncIterable<{ type: string; text?: string; message?: string }>) {
  const out: { type: string; text?: string; message?: string }[] = []
  for await (const c of it) out.push(c); return out
}

describe('CliAdapter', () => {
  it('does not record partial stdout from an unsuccessful turn as a final answer', async () => {
    vi.mocked(captureOnce).mockResolvedValue({ stdout: 'partial', stderr: 'fixture failed', code: 2, signal: null, durationMs: 1 })
    const adapter = new CliAdapter(() => profiles.claude)
    expect(await drain(adapter.run({
      participantId: 'p', profileId: 'claude', role: 'x', prompt: 'test', cwd: '/x', signal: new AbortController().signal,
    }))).toEqual([{ type: 'error', message: 'fixture failed' }])
  })
  it('substitui {{prompt}} nos args e emite final com stdout', async () => {
    ;(captureOnce as any).mockReset()
    ;(captureOnce as any).mockResolvedValue({ stdout: 'resposta', stderr: '', code: 0 })
    const a = new CliAdapter((id) => profiles[id])
    const chunks = await drain(a.run({ participantId: 'p', profileId: 'claude', role: 'x', prompt: 'oi', cwd: '/x', signal: new AbortController().signal }))
    expect((captureOnce as any).mock.calls[0][0].args).toEqual(['-p', 'oi'])
    expect(chunks).toEqual([{ type: 'final', text: 'resposta' }])
  })
  it('stdin mode manda prompt por stdin', async () => {
    ;(captureOnce as any).mockReset()
    ;(captureOnce as any).mockResolvedValue({ stdout: 'r', stderr: '', code: 0 })
    const a = new CliAdapter((id) => profiles[id])
    await drain(a.run({ participantId: 'p', profileId: 'withStdin', role: 'x', prompt: 'PP', cwd: '/x', signal: new AbortController().signal }))
    expect((captureOnce as any).mock.calls[0][0].stdin).toBe('PP')
  })
  it('systemArgsTemplate → args finais com --append-system-prompt e prompt sem prepend', async () => {
    ;(captureOnce as any).mockReset()
    ;(captureOnce as any).mockResolvedValue({ stdout: 'r', stderr: '', code: 0 })
    const a = new CliAdapter((id) => profiles[id])
    await drain(a.run({ participantId: 'p', profileId: 'withSysTpl', role: 'con', system: 'You are the con', prompt: 'oi', cwd: '/x', signal: new AbortController().signal }))
    expect((captureOnce as any).mock.calls[0][0].args).toEqual(['-p', 'oi', '--append-system-prompt', 'You are the con'])
  })
  it('sem systemArgsTemplate → system prepended no prompt', async () => {
    ;(captureOnce as any).mockReset()
    ;(captureOnce as any).mockResolvedValue({ stdout: 'r', stderr: '', code: 0 })
    const a = new CliAdapter((id) => profiles[id])
    await drain(a.run({ participantId: 'p', profileId: 'claude', role: 'con', system: 'SYS', prompt: 'oi', cwd: '/x', signal: new AbortController().signal }))
    expect((captureOnce as any).mock.calls[0][0].args).toEqual(['-p', 'SYS\n\noi'])
  })
  it('systemArgsTemplate sem {{system}} → fallback prepend, sem flag órfã', async () => {
    ;(captureOnce as any).mockReset()
    ;(captureOnce as any).mockResolvedValue({ stdout: 'r', stderr: '', code: 0 })
    const a = new CliAdapter((id) => profiles[id])
    await drain(a.run({ participantId: 'p', profileId: 'brokenSysTpl', role: 'con', system: 'SYS', prompt: 'oi', cwd: '/x', signal: new AbortController().signal }))
    expect((captureOnce as any).mock.calls[0][0].args).toEqual(['-p', 'SYS\n\noi'])
  })
  it('stdin + system → sysArgs presentes e prompt via stdin sem prepend', async () => {
    ;(captureOnce as any).mockReset()
    ;(captureOnce as any).mockResolvedValue({ stdout: 'r', stderr: '', code: 0 })
    const a = new CliAdapter((id) => profiles[id])
    await drain(a.run({ participantId: 'p', profileId: 'sysStdin', role: 'con', system: 'SYS', prompt: 'PP', cwd: '/x', signal: new AbortController().signal }))
    expect((captureOnce as any).mock.calls[0][0].args).toEqual(['-p', '--append-system-prompt', 'SYS'])
    expect((captureOnce as any).mock.calls[0][0].stdin).toBe('PP')
  })
  it('system vazio → nenhum arg extra', async () => {
    ;(captureOnce as any).mockReset()
    ;(captureOnce as any).mockResolvedValue({ stdout: 'r', stderr: '', code: 0 })
    const a = new CliAdapter((id) => profiles[id])
    await drain(a.run({ participantId: 'p', profileId: 'withSysTpl', role: 'con', system: '  ', prompt: 'oi', cwd: '/x', signal: new AbortController().signal }))
    expect((captureOnce as any).mock.calls[0][0].args).toEqual(['-p', 'oi'])
  })
  it('CaptureError -> chunk error', async () => {
    ;(captureOnce as any).mockReset()
    ;(captureOnce as any).mockRejectedValue(new (await import('./captureOnce')).CaptureError('timeout', 'boom'))
    const a = new CliAdapter((id) => profiles[id])
    const chunks = await drain(a.run({ participantId: 'p', profileId: 'claude', role: 'x', prompt: 'oi', cwd: '/x', signal: new AbortController().signal }))
    expect(chunks[0].type).toBe('error')
  })
})
