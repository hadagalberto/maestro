// F5 §4.7 — enforcement mecânico (claude) via hook PreToolUse + --settings extra;
// deploy-only documentado para codex/gemini (sem sistema de hooks equivalente hoje).

import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { cliKind } from '../mcp/inject'
import { SKILL_GATE_CJS } from './hookScript'

export interface EnforcerPaths { settingsPath: string; hookPath: string }

// Idempotente (boot): escreve sempre os mesmos dois arquivos (conteúdo determinístico) —
// seguro chamar em todo whenReady sem checar existência antes.
export function ensureEnforcerFiles(userDataDir: string): EnforcerPaths {
  const dir = join(userDataDir, 'skills')
  mkdirSync(dir, { recursive: true })
  const hookPath = join(dir, 'skill-gate.cjs')
  const settingsPath = join(dir, 'skill-gate-settings.json')
  writeFileSync(hookPath, SKILL_GATE_CJS)
  const settings = {
    hooks: {
      PreToolUse: [
        { matcher: 'Skill', hooks: [{ type: 'command', command: `node "${hookPath}"` }] },
      ],
    },
  }
  writeFileSync(settingsPath, JSON.stringify(settings, null, 2))
  return { settingsPath, hookPath }
}

export interface SkillsAug { args: string[]; env: Record<string, string> }

// claude + allowed!=null → injeta --settings + env; claude + allowed==null → nada (sem
// restrição, comportamento atual intocado); codex/gemini/desconhecido → sempre nada
// (deploy-only — sem hook equivalente hoje, documentado no painel).
export function skillsAugment(command: string, allowed: string[] | null, paths: EnforcerPaths): SkillsAug {
  if (allowed == null) return { args: [], env: {} }
  if (cliKind(command) !== 'claude') return { args: [], env: {} }
  return {
    args: ['--settings', paths.settingsPath],
    env: { MAESTRO_ALLOWED_SKILLS: allowed.join(',') },
  }
}

/**
 * Interseção entre agentSkills (ProfileEntry.skills, F3) e missionSkills (allowedSkills da
 * missão, F2/F4), tratando `undefined`/`null` como "universo" (sem filtro daquele lado).
 * `null` de retorno = nenhuma das duas fontes definiu lista → sem restrição alguma (nem
 * mesmo com role definido — a role skill só entra no resultado quando JÁ há restrição).
 * roleSkillId, quando há restrição, é sempre incluído (a skill do role nunca é bloqueada
 * pelo próprio gate que a auto-instalou).
 */
export function resolveAllowedSkills(
  agentSkills: string[] | undefined,
  missionSkills: string[] | null,
  roleSkillId: string | null,
): string[] | null {
  const defined: string[][] = []
  if (agentSkills !== undefined) defined.push(agentSkills)
  if (missionSkills !== null) defined.push(missionSkills)
  if (defined.length === 0) return null

  let result = defined[0]
  for (let i = 1; i < defined.length; i++) {
    const set = new Set(defined[i])
    result = result.filter((x) => set.has(x))
  }
  if (roleSkillId && !result.includes(roleSkillId)) result = [...result, roleSkillId]
  return result
}
