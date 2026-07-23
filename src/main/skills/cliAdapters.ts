// F5 §4.4 — tabela data-driven por CLI (dirs de scan, dir de instalação, nível de enforcement).
// Mesmo espírito de fileTargetsFor em src/main/mcp/inject.ts:65-72: dados, não código —
// adicionar/corrigir um CLI é editar a tabela, não a lógica do scanner/installer.

import { join } from 'node:path'
import { cliKind } from '../mcp/inject'
import { SKILL_ENFORCEMENT, type SkillCli, type SkillScope } from '@shared/skills'

export interface SkillDirCtx { home: string; projectRoot: string | null }
export interface SkillDirSpec {
  scope: SkillScope
  dir: (ctx: SkillDirCtx) => string | null
  recursive?: boolean
}
export interface CliSkillAdapter {
  cli: SkillCli
  dirs: SkillDirSpec[]
  installDir: (home: string) => string
  enforcement: 'hook' | 'deploy-only'
  // core (marketplace unificado) — dir de definições de agente (1 arquivo .md por agente,
  // ex.: claude: ~/.claude/agents/<id>.md). null = CLI sem convenção conhecida (installByType
  // recusa com mensagem amigável em vez de escrever num lugar especulativo).
  agentsDir: (home: string) => string | null
}

const ADAPTERS: Record<SkillCli, CliSkillAdapter> = {
  claude: {
    cli: 'claude',
    dirs: [
      { scope: 'user', dir: ({ home }) => join(home, '.claude', 'skills') },
      { scope: 'project', dir: ({ projectRoot }) => (projectRoot ? join(projectRoot, '.claude', 'skills') : null) },
      { scope: 'plugin', dir: ({ home }) => join(home, '.claude', 'plugins'), recursive: true },
    ],
    installDir: (home) => join(home, '.claude', 'skills'),
    enforcement: SKILL_ENFORCEMENT.claude,
    agentsDir: (home) => join(home, '.claude', 'agents'),
  },
  codex: {
    cli: 'codex',
    dirs: [
      { scope: 'user', dir: ({ home }) => join(home, '.codex', 'skills') },
    ],
    installDir: (home) => join(home, '.codex', 'skills'),
    enforcement: SKILL_ENFORCEMENT.codex,
    // codex não documenta uma convenção de "subagentes" equivalente hoje — null até existir.
    agentsDir: () => null,
  },
  gemini: {
    cli: 'gemini',
    // path especulativo (spec §4.4) — adapter é dado, não código; corrigir é editar 1 linha.
    dirs: [
      { scope: 'user', dir: ({ home }) => join(home, '.gemini', 'skills') },
    ],
    installDir: (home) => join(home, '.gemini', 'skills'),
    enforcement: SKILL_ENFORCEMENT.gemini,
    agentsDir: () => null,
  },
}

export function adapterFor(cli: SkillCli): CliSkillAdapter {
  return ADAPTERS[cli]
}

export function allAdapters(): CliSkillAdapter[] {
  return Object.values(ADAPTERS)
}

/** Deriva o SkillCli a partir do comando do pane (via cliKind); 'agy'/desconhecido → null. */
export function cliFromCommand(command: string): SkillCli | null {
  const kind = cliKind(command)
  if (kind === 'claude') return 'claude'
  if (kind === 'codex') return 'codex'
  if (kind === 'gemini') return 'gemini'
  return null
}
