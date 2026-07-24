// F8 (Harness automático) — executor concreto do LlmClassifyRunner (design §4.4: "usa o CLI
// já configurado em modo headless, no perfil marcado como tier barato — sem nova chave de
// API, sem novo SDK"). Molde de src/main/discussion/cliAdapter.ts: mesmo captureOnce, mesma
// resolução de template de args por perfil — só sem streaming (1 chamada, resposta completa).

import { captureOnce, CaptureError } from '../discussion/captureOnce'
import type { LlmClassifyRunner } from './classifyWithLlm'
import type { ProfileEntry } from '@shared/types'

const FALLBACK_TEMPLATE = ['-p', '{{prompt}}']

/**
 * `profile` deve ser o perfil resolvido para o tier `barato` (a escolha de QUAL perfil é
 * responsabilidade de quem monta este runner — settings.modelTiers / orchestratorModel — não
 * deste módulo, que só sabe rodar um prompt contra um perfil já decidido).
 */
export function createLlmClassifyRunner(profile: ProfileEntry, cwd: string): LlmClassifyRunner {
  return {
    async run(prompt, { timeoutMs }) {
      const template = profile.discuss?.argsTemplate ?? FALLBACK_TEMPLATE
      const useStdin = profile.discuss?.stdin === true
      const args = useStdin
        ? [...(profile.args ?? []), ...template.filter((a) => a !== '{{prompt}}')]
        : [...(profile.args ?? []), ...template.map((a) => (a === '{{prompt}}' ? prompt : a))]
      try {
        const r = await captureOnce({
          command: profile.command,
          args,
          cwd,
          env: profile.env,
          stdin: useStdin ? prompt : undefined,
          timeoutMs,
        })
        if (r.code !== 0) throw new Error(`exit ${r.code}: ${r.stderr.slice(0, 200)}`)
        return r.stdout
      } catch (e) {
        if (e instanceof CaptureError) throw new Error(`${e.reason}: ${e.message}`)
        throw e
      }
    },
  }
}
