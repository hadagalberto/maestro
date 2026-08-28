import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, rmSync, existsSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ensureEnforcerFiles, skillsAugment, resolveAllowedSkills } from './enforcer'

describe('resolveAllowedSkills', () => {
  it('undefined + null (sem role) → null (sem restrição)', () => {
    expect(resolveAllowedSkills(undefined, null, null)).toBeNull()
  })
  it('undefined + null + role → AINDA null (role solo não cria restrição)', () => {
    expect(resolveAllowedSkills(undefined, null, 'maestro-role-executor')).toBeNull()
  })
  it('lista do agente, sem missão → lista + role', () => {
    expect(resolveAllowedSkills(['a', 'b'], null, 'maestro-role-executor')).toEqual(['a', 'b', 'maestro-role-executor'])
  })
  it('lista vazia do agente ([] ≠ ausente) → só o role', () => {
    expect(resolveAllowedSkills([], null, 'maestro-role-executor')).toEqual(['maestro-role-executor'])
  })
  it('lista vazia do agente sem role → []', () => {
    expect(resolveAllowedSkills([], null, null)).toEqual([])
  })
  it('interseção quando agente e missão definidos', () => {
    expect(resolveAllowedSkills(['a', 'b', 'c'], ['b', 'c', 'd'], null)).toEqual(['b', 'c'])
  })
  it('interseção + role sempre incluído mesmo fora da interseção', () => {
    expect(resolveAllowedSkills(['a', 'b'], ['b', 'c'], 'maestro-role-scout')).toEqual(['b', 'maestro-role-scout'])
  })
  it('role já presente na lista não duplica', () => {
    expect(resolveAllowedSkills(['a', 'maestro-role-scout'], null, 'maestro-role-scout')).toEqual(['a', 'maestro-role-scout'])
  })
  it('só missão definida (agente undefined) → lista da missão + role', () => {
    expect(resolveAllowedSkills(undefined, ['x'], 'r')).toEqual(['x', 'r'])
  })
})

describe('skillsAugment', () => {
  const paths = { settingsPath: '/fake/settings.json', hookPath: '/fake/hook.cjs' }

  it('allowed==null sem role → nada, independente do CLI', () => {
    expect(skillsAugment('claude', null, paths)).toEqual({ args: [], env: {} })
    expect(skillsAugment('codex', null, paths)).toEqual({ args: [], env: {} })
  })
  it('claude + allowed → --settings + env CSV', () => {
    const r = skillsAugment('claude', ['a', 'b'], paths)
    expect(r.args).toEqual(['--settings', paths.settingsPath])
    expect(r.env).toEqual({ MAESTRO_ALLOWED_SKILLS: 'a,b' })
  })
  it('claude + role orchestrator sem allowlist → hook + MAESTRO_ROLE (pure-orch)', () => {
    const r = skillsAugment('claude', null, paths, 'orchestrator')
    expect(r.args).toEqual(['--settings', paths.settingsPath])
    expect(r.env).toEqual({ MAESTRO_ALLOWED_SKILLS: '*', MAESTRO_ROLE: 'orchestrator' })
  })
  it('claude + executor sem allowlist → nada (só orch força hook)', () => {
    expect(skillsAugment('claude', null, paths, 'executor')).toEqual({ args: [], env: {} })
  })
  it('claude + allowed + role → CSV + MAESTRO_ROLE', () => {
    const r = skillsAugment('claude', ['a'], paths, 'orchestrator')
    expect(r.env).toEqual({ MAESTRO_ALLOWED_SKILLS: 'a', MAESTRO_ROLE: 'orchestrator' })
  })
  it('claude.exe (windows) também reconhece via cliKind', () => {
    const r = skillsAugment('C:\\bin\\claude.exe', ['a'], paths)
    expect(r.args).toEqual(['--settings', paths.settingsPath])
  })
  it('codex + allowed → deploy-only, nada injetado', () => {
    expect(skillsAugment('codex', ['a', 'b'], paths)).toEqual({ args: [], env: {} })
  })
  it('codex + orchestrator → deploy-only (sem hook)', () => {
    expect(skillsAugment('codex', null, paths, 'orchestrator')).toEqual({ args: [], env: {} })
  })
  it('gemini + allowed → deploy-only, nada injetado', () => {
    expect(skillsAugment('gemini', ['a'], paths)).toEqual({ args: [], env: {} })
  })
  it('CLI desconhecido → nada injetado', () => {
    expect(skillsAugment('some-other-cli', ['a'], paths)).toEqual({ args: [], env: {} })
  })
})

describe('ensureEnforcerFiles', () => {
  let userData: string
  beforeEach(() => { userData = mkdtempSync(join(tmpdir(), 'maestro-enforcer-')) })
  afterEach(() => { rmSync(userData, { recursive: true, force: true }) })

  it('escreve hook + settings e devolve os paths', () => {
    const paths = ensureEnforcerFiles(userData)
    expect(existsSync(paths.hookPath)).toBe(true)
    expect(existsSync(paths.settingsPath)).toBe(true)
    const settings = JSON.parse(readFileSync(paths.settingsPath, 'utf8'))
    expect(settings.hooks.PreToolUse[0].matcher).toBe('.*')
    expect(settings.hooks.PreToolUse[0].hooks[0].command).toContain(paths.hookPath)
  })

  it('idempotente: chamar de novo não falha e devolve os mesmos paths', () => {
    const p1 = ensureEnforcerFiles(userData)
    const p2 = ensureEnforcerFiles(userData)
    expect(p2).toEqual(p1)
    expect(existsSync(p1.hookPath)).toBe(true)
  })
})
