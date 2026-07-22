import { describe, it, expect } from 'vitest'
import {
  agentRoleSchema,
  configSet,
  effortSchema,
  maestroConfigSchema,
  profileEntrySchema,
  ptyCreate,
} from './schemas'

describe('agentRoleSchema / effortSchema', () => {
  it('aceita os 4 roles canônicos', () => {
    for (const role of ['orchestrator', 'executor', 'scout', 'reviewer'] as const) {
      expect(agentRoleSchema.safeParse(role).success).toBe(true)
    }
  })

  it('rejeita role desconhecido', () => {
    expect(agentRoleSchema.safeParse('admin').success).toBe(false)
  })

  it('aceita a escala de effort Overclock', () => {
    for (const e of ['minimal', 'low', 'medium', 'high', 'xhigh'] as const) {
      expect(effortSchema.safeParse(e).success).toBe(true)
    }
  })

  it('rejeita effort inválido', () => {
    expect(effortSchema.safeParse('max').success).toBe(false)
  })
})

describe('profileEntrySchema (campos de agente F3)', () => {
  it('aceita entry mínimo sem campos de agente (retrocompat)', () => {
    const r = profileEntrySchema.safeParse({ command: 'claude' })
    expect(r.success).toBe(true)
    if (r.success) {
      expect(r.data.args).toEqual([])
      expect(r.data.autoStart).toBe(false)
      expect(r.data.role).toBeUndefined()
      expect(r.data.model).toBeUndefined()
      expect(r.data.effort).toBeUndefined()
      expect(r.data.skills).toBeUndefined()
    }
  })

  it('aceita role/model/effort/skills opcionais', () => {
    const r = profileEntrySchema.safeParse({
      command: 'claude',
      role: 'orchestrator',
      model: 'claude-opus-4',
      effort: 'high',
      skills: ['review', 'plan'],
    })
    expect(r.success).toBe(true)
    if (r.success) {
      expect(r.data.role).toBe('orchestrator')
      expect(r.data.model).toBe('claude-opus-4')
      expect(r.data.effort).toBe('high')
      expect(r.data.skills).toEqual(['review', 'plan'])
    }
  })

  it('rejeita role inválido com path', () => {
    const r = profileEntrySchema.safeParse({ command: 'claude', role: 'boss' })
    expect(r.success).toBe(false)
    if (!r.success) {
      expect(r.error.issues.some((i) => i.path.includes('role'))).toBe(true)
    }
  })

  it('rejeita effort inválido com path', () => {
    const r = profileEntrySchema.safeParse({ command: 'claude', effort: 'ultra' })
    expect(r.success).toBe(false)
    if (!r.success) {
      expect(r.error.issues.some((i) => i.path.includes('effort'))).toBe(true)
    }
  })

  it('rejeita profile sem command', () => {
    expect(profileEntrySchema.safeParse({ args: [] }).success).toBe(false)
  })
})

describe('maestroConfigSchema', () => {
  it('v1 atual parseia igual e aplica defaults', () => {
    const r = maestroConfigSchema.safeParse({ version: 1, profiles: { claude: { command: 'claude' } } })
    expect(r.success).toBe(true)
    if (r.success) {
      expect(r.data.version).toBe(1)
      expect(r.data.profiles?.claude.args).toEqual([])
      expect(r.data.profiles?.claude.autoStart).toBe(false)
      expect(r.data.agents).toBeUndefined()
    }
  })

  it('v1 com campos novos por perfil é aceito (decisão provisória)', () => {
    const r = maestroConfigSchema.safeParse({
      version: 1,
      profiles: {
        queen: {
          command: 'claude',
          role: 'orchestrator',
          model: 'sonnet',
          effort: 'medium',
          skills: ['coord'],
        },
      },
    })
    expect(r.success).toBe(true)
    if (r.success) {
      expect(r.data.profiles?.queen.role).toBe('orchestrator')
      expect(r.data.profiles?.queen.effort).toBe('medium')
    }
  })

  it('v2 com agents: parseia (alias de profiles)', () => {
    const r = maestroConfigSchema.safeParse({
      version: 2,
      agents: { scout: { command: 'claude', role: 'scout' } },
    })
    expect(r.success).toBe(true)
    if (r.success) {
      expect(r.data.version).toBe(2)
      expect(r.data.agents?.scout.role).toBe('scout')
      expect(r.data.profiles).toBeUndefined()
    }
  })

  it('v2 com profiles: (sem agents) também é válido', () => {
    const r = maestroConfigSchema.safeParse({ version: 2, profiles: { a: { command: 'codex' } } })
    expect(r.success).toBe(true)
  })

  it('agents + profiles juntos → problem em agents', () => {
    const r = maestroConfigSchema.safeParse({
      version: 2,
      profiles: { a: { command: 'claude' } },
      agents: { b: { command: 'codex' } },
    })
    expect(r.success).toBe(false)
    if (!r.success) {
      const issue = r.error.issues.find((i) => i.path[0] === 'agents')
      expect(issue?.message).toMatch(/profiles: OU agents/)
    }
  })

  it('sem profiles nem agents → problem em profiles', () => {
    const r = maestroConfigSchema.safeParse({ version: 1 })
    expect(r.success).toBe(false)
    if (!r.success) {
      const issue = r.error.issues.find((i) => i.path[0] === 'profiles')
      expect(issue?.message).toMatch(/profiles: \(v1\) ou agents: \(v2\)/)
    }
  })

  it('agents em v1 → problem (requer version: 2)', () => {
    const r = maestroConfigSchema.safeParse({
      version: 1,
      agents: { a: { command: 'claude' } },
    })
    expect(r.success).toBe(false)
    if (!r.success) {
      // sem profiles e agents em v1: superRefine pode emitir as duas issues
      const agentsIssue = r.error.issues.find(
        (i) => i.path[0] === 'agents' && String(i.message).includes('version: 2'),
      )
      expect(agentsIssue).toBeDefined()
    }
  })

  it('rejeita version desconhecida', () => {
    expect(maestroConfigSchema.safeParse({ version: 3, profiles: {} }).success).toBe(false)
  })

  it('role inválido no YAML → problem com path no perfil', () => {
    const r = maestroConfigSchema.safeParse({
      version: 1,
      profiles: { claude: { command: 'claude', role: 'tyrant' } },
    })
    expect(r.success).toBe(false)
    if (!r.success) {
      const issue = r.error.issues.find((i) => i.path.includes('role'))
      expect(issue?.path).toEqual(expect.arrayContaining(['profiles', 'claude', 'role']))
    }
  })

  it('effort inválido no YAML → problem com path no perfil', () => {
    const r = maestroConfigSchema.safeParse({
      version: 2,
      agents: { worker: { command: 'codex', effort: 'insane' } },
    })
    expect(r.success).toBe(false)
    if (!r.success) {
      const issue = r.error.issues.find((i) => i.path.includes('effort'))
      expect(issue?.path).toEqual(expect.arrayContaining(['agents', 'worker', 'effort']))
    }
  })
})

describe('ptyCreate origin/projectRoot refine', () => {
  const base = { id: 'a', command: 'bash', cwd: '/x', cols: 80, rows: 24 }
  it('origin user dispensa projectRoot', () => {
    expect(ptyCreate.safeParse({ ...base, origin: 'user' }).success).toBe(true)
  })
  it('origin project exige projectRoot', () => {
    expect(ptyCreate.safeParse({ ...base, origin: 'project' }).success).toBe(false)
    expect(ptyCreate.safeParse({ ...base, origin: 'project', projectRoot: '/x' }).success).toBe(true)
  })
  it('default origin = user', () => {
    const r = ptyCreate.safeParse(base)
    expect(r.success && r.data.origin).toBe('user')
  })
})

describe('ptyCreate role (F3)', () => {
  const base = { id: 'a', command: 'bash', cwd: '/x', cols: 80, rows: 24 }

  it('aceita role opcional e rejeita role inválido', () => {
    const withRole = ptyCreate.safeParse({ ...base, role: 'executor' })
    expect(withRole.success).toBe(true)
    if (withRole.success) expect(withRole.data.role).toBe('executor')

    expect(ptyCreate.safeParse(base).success).toBe(true)
    expect(ptyCreate.safeParse({ ...base, role: 'admin' }).success).toBe(false)
  })
})

describe('paneConfigSchema via configSet (role F3)', () => {
  const pane = {
    id: 'p1',
    name: 'claude',
    command: 'claude',
    cwd: '/repo',
  }

  it('aceita pane com role opcional', () => {
    const withRole = configSet.safeParse({ patch: { panes: [{ ...pane, role: 'reviewer' }] } })
    expect(withRole.success).toBe(true)
    if (withRole.success) expect(withRole.data.patch.panes?.[0]?.role).toBe('reviewer')

    const without = configSet.safeParse({ patch: { panes: [pane] } })
    expect(without.success).toBe(true)
    if (without.success) expect(without.data.patch.panes?.[0]?.role).toBeUndefined()
  })

  it('rejeita role inválido no pane', () => {
    expect(configSet.safeParse({ patch: { panes: [{ ...pane, role: 'god' }] } }).success).toBe(false)
  })
})

describe('configSet strips non-renderer keys (trust bypass guard)', () => {
  it('drops trust/currentProject/globalProfiles from patch', () => {
    const r = configSet.safeParse({ patch: { activeLayout: 'two', layoutSizes: {}, panes: [], trust: { trustedFolders: ['C:\\'], deniedFolders: [] }, currentProject: '/x', globalProfiles: { a: { command: 'x' } } } })
    expect(r.success).toBe(true)
    if (r.success) {
      expect('trust' in r.data.patch).toBe(false)
      expect('currentProject' in r.data.patch).toBe(false)
      expect('globalProfiles' in r.data.patch).toBe(false)
      // v3: layout deixou de existir — as chaves antigas também são descartadas
      expect('activeLayout' in r.data.patch).toBe(false)
      expect('layoutSizes' in r.data.patch).toBe(false)
      // chave conhecida sobrevive
      expect('panes' in r.data.patch).toBe(true)
    }
  })
})
