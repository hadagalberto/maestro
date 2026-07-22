// F5 §7 — executa o skill-gate.cjs REAL via child_process (não a constante string
// diretamente), com stdin JSON, como o claude realmente invoca no PreToolUse.

import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { SKILL_GATE_CJS } from './hookScript'

let dir: string
let hookPath: string
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'maestro-hook-'))
  hookPath = join(dir, 'skill-gate.cjs')
  writeFileSync(hookPath, SKILL_GATE_CJS)
})
afterEach(() => { rmSync(dir, { recursive: true, force: true }) })

function runHook(input: unknown, env: Record<string, string | undefined>): { stdout: string; status: number } {
  const merged: Record<string, string> = { ...process.env } as Record<string, string>
  delete merged.MAESTRO_ALLOWED_SKILLS
  for (const [k, v] of Object.entries(env)) { if (v === undefined) delete merged[k]; else merged[k] = v }
  try {
    const stdout = execFileSync(process.execPath, [hookPath], {
      input: JSON.stringify(input),
      env: merged,
      encoding: 'utf8',
    })
    return { stdout, status: 0 }
  } catch (e) {
    const err = e as { stdout?: string; status?: number }
    return { stdout: err.stdout ?? '', status: err.status ?? 1 }
  }
}

describe('skill-gate.cjs (executado de verdade)', () => {
  it('MAESTRO_ALLOWED_SKILLS ausente → allow (sem stdout, exit 0)', () => {
    const r = runHook({ tool_name: 'Skill', tool_input: { skill: 'anything' } }, { MAESTRO_ALLOWED_SKILLS: undefined })
    expect(r.status).toBe(0)
    expect(r.stdout.trim()).toBe('')
  })

  it("MAESTRO_ALLOWED_SKILLS='*' → allow", () => {
    const r = runHook({ tool_name: 'Skill', tool_input: { skill: 'anything' } }, { MAESTRO_ALLOWED_SKILLS: '*' })
    expect(r.status).toBe(0)
    expect(r.stdout.trim()).toBe('')
  })

  it('skill na allowlist CSV → allow', () => {
    const r = runHook({ tool_name: 'Skill', tool_input: { skill: 'b' } }, { MAESTRO_ALLOWED_SKILLS: 'a,b,c' })
    expect(r.status).toBe(0)
    expect(r.stdout.trim()).toBe('')
  })

  it('skill fora da allowlist → deny com JSON permissionDecision', () => {
    const r = runHook({ tool_name: 'Skill', tool_input: { skill: 'z' } }, { MAESTRO_ALLOWED_SKILLS: 'a,b,c' })
    expect(r.status).toBe(0) // fail-open no exit code — decisão vem no JSON
    const body = JSON.parse(r.stdout)
    expect(body.hookSpecificOutput).toMatchObject({
      hookEventName: 'PreToolUse',
      permissionDecision: 'deny',
    })
    expect(body.hookSpecificOutput.permissionDecisionReason).toMatch(/allowlist/)
  })

  it('stdin sem tool_input.skill + allowlist definida → deny (skill nulo nunca está na lista)', () => {
    const r = runHook({ tool_name: 'Skill' }, { MAESTRO_ALLOWED_SKILLS: 'a' })
    const body = JSON.parse(r.stdout)
    expect(body.hookSpecificOutput.permissionDecision).toBe('deny')
  })
})
