import { describe, it, expect } from 'vitest'
import type { Profile } from '@shared/types'
import { paneFromProfile, resolveActiveMission } from './paneFromProfile'

const profile = (extra: Partial<Profile> = {}): Profile => ({
  id: 'prof-1',
  name: 'Claude',
  command: 'claude',
  args: ['--model', 'opus'],
  autoStart: false,
  source: 'global',
  ...extra,
})

describe('paneFromProfile', () => {
  it('sem missão: cwd = p.cwd ?? projectRoot ?? "." e sem missionId/MAESTRO_MISSION_ID', () => {
    const pane = paneFromProfile(profile({ cwd: '/perfil' }), {
      id: 'pane-1',
      projectRoot: '/proj',
      baseEnv: { MAESTRO_MCP_URL: 'http://q' },
    })
    expect(pane.id).toBe('pane-1')
    expect(pane.cwd).toBe('/perfil')
    expect(pane.projectRoot).toBe('/proj')
    expect(pane.missionId).toBeUndefined()
    expect(pane.env?.MAESTRO_MISSION_ID).toBeUndefined()
    expect(pane.env?.MAESTRO_TERMINAL_ID).toBe('pane-1')
    expect(pane.env?.MAESTRO_MCP_URL).toBe('http://q')
  })

  it('sem missão e sem p.cwd: cai no projectRoot', () => {
    const pane = paneFromProfile(profile(), {
      id: 'pane-2',
      projectRoot: '/proj',
      baseEnv: {},
    })
    expect(pane.cwd).toBe('/proj')
  })

  it('sem missão, sem p.cwd, sem root: cwd = "."', () => {
    const pane = paneFromProfile(profile(), {
      id: 'pane-3',
      projectRoot: null,
      baseEnv: {},
    })
    expect(pane.cwd).toBe('.')
    expect(pane.projectRoot).toBeUndefined()
  })

  it('com missão + worktree: worktree vence p.cwd; injeta missionId e MAESTRO_MISSION_ID', () => {
    const pane = paneFromProfile(profile({ cwd: '/perfil' }), {
      id: 'pane-4',
      projectRoot: '/proj',
      mission: { id: 'm-1', worktreePath: '/proj-worktrees/fix-auth-aabbccdd' },
      baseEnv: {},
    })
    expect(pane.cwd).toBe('/proj-worktrees/fix-auth-aabbccdd')
    // trust gate continua no root real
    expect(pane.projectRoot).toBe('/proj')
    expect(pane.missionId).toBe('m-1')
    expect(pane.env?.MAESTRO_MISSION_ID).toBe('m-1')
    expect(pane.env?.MAESTRO_TERMINAL_ID).toBe('pane-4')
  })

  it('com missão sem worktree: cwd = p.cwd ?? root; ainda anexa missionId', () => {
    const pane = paneFromProfile(profile({ cwd: '/perfil' }), {
      id: 'pane-5',
      projectRoot: '/proj',
      mission: { id: 'm-2' },
      baseEnv: {},
    })
    expect(pane.cwd).toBe('/perfil')
    expect(pane.missionId).toBe('m-2')
    expect(pane.env?.MAESTRO_MISSION_ID).toBe('m-2')
  })

  it('com missão sem worktree e sem p.cwd: cwd = projectRoot', () => {
    const pane = paneFromProfile(profile(), {
      id: 'pane-6',
      projectRoot: '/proj',
      mission: { id: 'm-3' },
      baseEnv: {},
    })
    expect(pane.cwd).toBe('/proj')
    expect(pane.missionId).toBe('m-3')
  })

  it('propaga parentId, yolo args e origin project', () => {
    const pane = paneFromProfile(
      profile({ source: 'project', yolo: true, autoRestart: true, color: '#f00' }),
      { id: 'pane-7', projectRoot: '/proj', parentId: 'parent-x', baseEnv: {} },
    )
    expect(pane.parentId).toBe('parent-x')
    expect(pane.origin).toBe('project')
    expect(pane.autoRestart).toBe(true)
    expect(pane.color).toBe('#f00')
    expect(pane.args).toContain('--dangerously-skip-permissions')
  })

  // ── F3 §4.12: harness (role / model / effort) ───────────────────────────

  it('propaga role do agente no PaneConfig', () => {
    const pane = paneFromProfile(
      profile({ role: 'orchestrator', model: 'opus' }),
      { id: 'pane-role', projectRoot: '/proj', baseEnv: {} },
    )
    expect(pane.role).toBe('orchestrator')
  })

  it('sem role no perfil → PaneConfig sem role (retrocompat)', () => {
    const pane = paneFromProfile(profile(), {
      id: 'pane-norole',
      projectRoot: '/proj',
      baseEnv: {},
    })
    expect(pane.role).toBeUndefined()
  })

  it('orchestrator claude: injeta --disallowedTools e model do agente', () => {
    // perfil sem --model nos args; model vem do campo do agente
    const pane = paneFromProfile(
      profile({
        args: [],
        role: 'orchestrator',
        model: 'opus',
        effort: 'high',
      }),
      { id: 'pane-orch', projectRoot: '/proj', baseEnv: {} },
    )
    expect(pane.args).toEqual([
      '--model', 'opus',
      '--disallowedTools', 'Bash,Edit,Write,NotebookEdit',
      '--allowedTools', 'mcp__maestro__*,Read,Grep,Glob,Skill,TodoWrite,WebSearch,WebFetch',
    ])
    expect(pane.env?.MAX_THINKING_TOKENS).toBe('16384')
    expect(pane.role).toBe('orchestrator')
  })

  it('invocação vence model/effort do agente; role permanece', () => {
    const pane = paneFromProfile(
      profile({
        args: [],
        role: 'reviewer',
        model: 'opus',
        effort: 'high',
      }),
      {
        id: 'pane-inv',
        projectRoot: '/proj',
        baseEnv: {},
        invocation: { model: 'sonnet', effort: 'low' },
      },
    )
    expect(pane.role).toBe('reviewer')
    expect(pane.args).toEqual([
      '--model', 'sonnet',
      '--disallowedTools', 'Edit,Write,NotebookEdit',
      '--allowedTools', 'mcp__maestro__*,Read,Grep,Glob,Skill,TodoWrite,WebSearch,WebFetch',
    ])
    expect(pane.env?.MAX_THINKING_TOKENS).toBe('4096')
  })

  it('codex + role restritivo + yolo: role vence (suppressYolo)', () => {
    const pane = paneFromProfile(
      profile({
        command: 'codex',
        args: [],
        role: 'scout',
        yolo: true,
      }),
      { id: 'pane-yolo', projectRoot: '/proj', baseEnv: {} },
    )
    expect(pane.args).toEqual(['--sandbox', 'read-only'])
    expect(pane.args).not.toContain('--dangerously-bypass-approvals-and-sandbox')
  })

  it('codex executor + yolo: yolo aplica (sem suppress)', () => {
    const pane = paneFromProfile(
      profile({
        command: 'codex',
        args: [],
        role: 'executor',
        yolo: true,
      }),
      { id: 'pane-exec-yolo', projectRoot: '/proj', baseEnv: {} },
    )
    expect(pane.args).toContain('--dangerously-bypass-approvals-and-sandbox')
    expect(pane.args).not.toContain('--sandbox')
  })

  it('p.env do usuário vence hi.env (OPENCODE_PERMISSION / MAX_THINKING_TOKENS)', () => {
    const pane = paneFromProfile(
      profile({
        command: 'opencode',
        args: [],
        role: 'orchestrator',
        env: { OPENCODE_PERMISSION: '{"*":"allow"}' },
      }),
      { id: 'pane-env', projectRoot: '/proj', baseEnv: {} },
    )
    expect(pane.env?.OPENCODE_PERMISSION).toBe('{"*":"allow"}')
  })

  it('args do perfil + yolo + harness na ordem correta', () => {
    const pane = paneFromProfile(
      profile({
        args: ['--verbose'],
        role: 'orchestrator',
        model: 'haiku',
        yolo: true,
      }),
      { id: 'pane-order', projectRoot: '/proj', baseEnv: {} },
    )
    expect(pane.args).toEqual([
      '--verbose',
      '--dangerously-skip-permissions',
      '--model', 'haiku',
      '--disallowedTools', 'Bash,Edit,Write,NotebookEdit',
      '--allowedTools', 'mcp__maestro__*,Read,Grep,Glob,Skill,TodoWrite,WebSearch,WebFetch',
    ])
  })

  // CLI forçado pela tabela de harness por tipo de task
  it('opts.cli troca o binário e descarta os args do perfil (escritos para o CLI antigo)', () => {
    const pane = paneFromProfile(profile({ command: 'codex', args: ['-m', 'gpt-5.1'] }), {
      id: 'pane-cli-1',
      projectRoot: '/proj',
      cli: 'gemini',
      baseEnv: {},
    })
    expect(pane.command).toBe('gemini')
    expect(pane.args).not.toContain('-m')
    expect(pane.args).not.toContain('gpt-5.1')
  })

  it('opts.cli reinjeta harness com as flags do CLI NOVO', () => {
    const pane = paneFromProfile(profile({ command: 'claude', args: [], model: 'opus' }), {
      id: 'pane-cli-2',
      projectRoot: '/proj',
      cli: 'codex',
      baseEnv: {},
    })
    // claude usaria --model; codex usa -m
    expect(pane.command).toBe('codex')
    expect(pane.args).toEqual(['-m', 'opus'])
  })

  it('antigravity vira o binário agy', () => {
    const pane = paneFromProfile(profile({ command: 'claude', args: [] }), {
      id: 'pane-cli-3', projectRoot: '/proj', cli: 'antigravity', baseEnv: {},
    })
    expect(pane.command).toBe('agy')
  })

  it('opts.cli igual ao CLI do perfil é no-op (args do perfil preservados)', () => {
    const pane = paneFromProfile(profile({ command: 'claude.cmd', args: ['--verbose'] }), {
      id: 'pane-cli-4',
      projectRoot: '/proj',
      cli: 'claude',
      baseEnv: {},
    })
    expect(pane.command).toBe('claude.cmd')
    expect(pane.args).toContain('--verbose')
  })

  it('sem opts.cli nada muda', () => {
    const pane = paneFromProfile(profile({ command: 'codex', args: ['--flag'] }), {
      id: 'pane-cli-5', projectRoot: '/proj', baseEnv: {},
    })
    expect(pane.command).toBe('codex')
    expect(pane.args).toContain('--flag')
  })
})

describe('resolveActiveMission', () => {
  const missions = [
    { id: 'm-a', worktreePath: '/wt-a' },
    { id: 'm-b' },
  ]

  it('null se activeMissionId é null', () => {
    expect(resolveActiveMission(null, missions)).toBeNull()
  })

  it('null se id não está na lista', () => {
    expect(resolveActiveMission('m-ghost', missions)).toBeNull()
  })

  it('devolve a missão ativa', () => {
    expect(resolveActiveMission('m-a', missions)).toEqual({ id: 'm-a', worktreePath: '/wt-a' })
    expect(resolveActiveMission('m-b', missions)).toEqual({ id: 'm-b' })
  })
})
