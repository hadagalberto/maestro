import { captureOnce, CaptureError } from './captureOnce'
import type { AgentAdapter, AgentChunk, AgentTurnRequest } from '@shared/discussion/types'
import type { ProfileEntry } from '@shared/types'

const FALLBACK = ['-p', '{{prompt}}']

export class CliAdapter implements AgentAdapter {
  constructor(private getProfile: (id: string) => ProfileEntry | undefined) {}

  async *run(req: AgentTurnRequest): AsyncIterable<AgentChunk> {
    const profile = this.getProfile(req.profileId)
    if (!profile) { yield { type: 'error', message: `perfil ${req.profileId} não encontrado` }; return }
    const d = profile.discuss
    const template = d?.argsTemplate ?? FALLBACK
    const useStdin = d?.stdin === true
    // Entrega do system prompt dos papéis: template nativo (ex. claude
    // --append-system-prompt) quando o perfil declara systemArgsTemplate com o
    // placeholder {{system}}; senão fallback prepend no prompt. Template sem o
    // placeholder é tratado como ausente — nunca injeta flag órfã.
    const sys = req.system?.trim()
    const hasSysTpl = !!d?.systemArgsTemplate?.includes('{{system}}')
    const sysArgs = sys && hasSysTpl ? d!.systemArgsTemplate!.map((a) => (a === '{{system}}' ? sys : a)) : []
    const prompt = sys && !hasSysTpl ? `${sys}\n\n${req.prompt}` : req.prompt
    const args = useStdin
      ? [...(profile.args ?? []), ...template.filter((a) => a !== '{{prompt}}'), ...sysArgs]
      : [...(profile.args ?? []), ...template.map((a) => (a === '{{prompt}}' ? prompt : a)), ...sysArgs]
    try {
      const r = await captureOnce({
        command: profile.command, args, cwd: req.cwd,
        env: profile.env, stdin: useStdin ? prompt : undefined,
        timeoutMs: d?.timeoutMs, signal: req.signal,
      })
      if (r.code !== 0) {
        yield { type: 'error', message: r.stderr.trim() || `CLI encerrado (${r.signal ?? r.code})` }
      } else {
        yield { type: 'final', text: r.stdout.trim() }
      }
    } catch (e) {
      const msg = e instanceof CaptureError ? `${e.reason}: ${e.message}` : e instanceof Error ? e.message : String(e)
      yield { type: 'error', message: msg }
    }
  }
}
