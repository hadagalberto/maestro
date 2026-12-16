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
      timeout: 3000,
      maxBuffer: 16 * 1024,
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

  it('orchestrator + Bash → deny (pure-orch)', () => {
    const r = runHook({ tool_name: 'Bash', tool_input: { command: 'ls' } }, {
      MAESTRO_ROLE: 'orchestrator',
      MAESTRO_ALLOWED_SKILLS: '*',
    })
    expect(r.status).toBe(0)
    const body = JSON.parse(r.stdout)
    expect(body.hookSpecificOutput.permissionDecision).toBe('deny')
    expect(body.hookSpecificOutput.permissionDecisionReason).toMatch(/só orquestra/i)
  })

  it('orchestrator + Edit/Write → deny', () => {
    for (const tool of ['Edit', 'Write', 'MultiEdit', 'NotebookEdit']) {
      const r = runHook({ tool_name: tool, tool_input: {} }, { MAESTRO_ROLE: 'orchestrator', MAESTRO_ALLOWED_SKILLS: '*' })
      expect(JSON.parse(r.stdout).hookSpecificOutput.permissionDecision, tool).toBe('deny')
    }
  })

  it('orchestrator + Read → allow (leitura não é execução)', () => {
    const r = runHook({ tool_name: 'Read', tool_input: { file_path: 'x' } }, {
      MAESTRO_ROLE: 'orchestrator',
      MAESTRO_ALLOWED_SKILLS: '*',
    })
    expect(r.status).toBe(0)
    expect(r.stdout.trim()).toBe('')
  })

  it('executor + Bash → allow (workers executam)', () => {
    const r = runHook({ tool_name: 'Bash', tool_input: { command: 'ls' } }, {
      MAESTRO_ROLE: 'executor',
      MAESTRO_ALLOWED_SKILLS: '*',
    })
    expect(r.status).toBe(0)
    expect(r.stdout.trim()).toBe('')
  })

  it('sem role + Bash → allow (retrocompat)', () => {
    const r = runHook({ tool_name: 'Bash' }, { MAESTRO_ALLOWED_SKILLS: '*' })
    expect(r.stdout.trim()).toBe('')
  })
})
