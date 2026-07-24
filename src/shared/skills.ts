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

// F-core (marketplace unificado) — item do catálogo pode ser uma skill, um agente, um
// hook ou (F8, MCP install) um servidor mcp. Ausente no index.json (registries antigos) →
// 'skill' (retrocompat total, ver catalogItemSchema em shared/schemas.ts).
// F8 (MCP install) — 'mcp' agora tem instalador (installByType.installCatalogItem →
// merge no config MCP do CLI: claude/gemini via JSON, codex via TOML só p/ stdio).
// F8 (Harness automático §7.1) — 'recipe' é dado que o Maestro executa (não prosa pra CLI
// ler): instalar grava a receita no RecipesStore do usuário via installByType.ts, ignorando
// o `cli` alvo (a receita não pertence a nenhum CLI). Ver installByType.ts "case 'recipe'".
export type CatalogItemType = 'skill' | 'agent' | 'hook' | 'mcp' | 'recipe'

export interface CatalogItem {
  id: string
  name: string
  description: string
  version: string
  tags: string[]
  clis: SkillCli[]              // compatibilidade declarada
  dir: string                   // ex.: 'skills/git-worktrees'
  files: string[]               // relativos a dir; SKILL.md/agent.md/hook.json conforme type
  sha256?: Record<string, string>
  // opcional na interface (retrocompat com literais/testes existentes sem o campo); o
  // schema (catalogItemSchema) aplica default 'skill' ao parsear — helper catalogItemType()
  // abaixo é a forma canônica de ler o tipo efetivo de um item.
  type?: CatalogItemType
  // F8 (App schema+multi) — atribuição/licença, todos opcionais (retrocompat total: itens de
  // index.json pré-existentes não têm nenhum destes campos). Alimentam o badge de
  // licença/fonte no MarketplacePanel; ausência não impede a instalação.
  license?: string   // ex.: 'MIT', 'Apache-2.0' (identificador livre, não validado contra SPDX nesta fase)
  source?: string     // origem legível (ex.: URL do repo upstream ou nome da fonte)
  author?: string     // nome/handle do autor upstream
}

/** Tipo efetivo do item — 'skill' quando ausente (retrocompat com index.json pré-existente). */
export function catalogItemType(item: Pick<CatalogItem, 'type'>): CatalogItemType {
  return item.type ?? 'skill'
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
