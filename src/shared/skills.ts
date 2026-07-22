// F5 — tipos compartilhados main↔renderer para skills instaladas + catálogo (marketplace OSS).

export type SkillCli = 'claude' | 'codex' | 'gemini'
export type SkillScope = 'user' | 'project' | 'plugin'
export type SkillEnforcement = 'hook' | 'deploy-only'

export interface SkillPresence {
  cli: SkillCli
  scope: SkillScope
  path: string
  managedByMaestro: boolean
}

export interface SkillInfo {
  id: string                    // slug do diretório (case-fold no win32)
  name: string                  // frontmatter.name ?? id
  description: string           // frontmatter.description ?? ''
  version?: string
  presences: SkillPresence[]    // badges por CLI derivam daqui
  warnings?: string[]           // ex.: 'frontmatter inválido'
}

export interface CatalogItem {
  id: string
  name: string
  description: string
  version: string
  tags: string[]
  clis: SkillCli[]              // compatibilidade declarada
  dir: string                   // ex.: 'skills/git-worktrees'
  files: string[]               // relativos a dir; SKILL.md obrigatório
  sha256?: Record<string, string>
}

export interface CatalogIndex {
  version: 1
  updatedAt: string
  items: CatalogItem[]
}

export interface CatalogSearchResult extends CatalogItem {
  installed: SkillCli[]
}

// Critério de sucesso #6 (F5): nível de enforcement por CLI, para o painel mostrar e a
// spec documentar (§6/Apêndice) — claude tem hook mecânico (PreToolUse nega a invocação);
// codex/gemini são deploy-only (só a instalação é restrita; sem bloqueio de invocação).
// Fonte única também consumida por src/main/skills/cliAdapters.ts.
export const SKILL_ENFORCEMENT: Record<SkillCli, SkillEnforcement> = {
  claude: 'hook',
  codex: 'deploy-only',
  gemini: 'deploy-only',
}
