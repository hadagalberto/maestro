// Catálogos — inventário READ-ONLY por CLI (molde da tela CATALOG do Overclock: MCPs,
// Hooks, Rules, Tools, Plugins). Reusa o espírito de scanner.ts/cliAdapters.ts: nunca lança
// (arquivo ausente/parse ruim → item vazio), stateless (relê o FS a cada chamada).
//
// Fontes por CLI (best-effort — nem toda combinação é documentada oficialmente; onde a
// spec do CLI é especulativa isso está anotado, mesmo espírito do comentário em
// cliAdapters.ts sobre o path do gemini):
//   MCPs   claude: ~/.claude.json (mcpServers) + <proj>/.mcp.json + settings.json mcpServers
//          codex:  ~/.codex/config.toml [mcp_servers.<nome>]
//          gemini: ~/.gemini/settings.json (mcpServers) [+ <proj>/.gemini/settings.json]
//   Hooks  claude: settings.json hooks{event -> [{matcher, hooks:[{type,command,timeout}]}]}
//          codex:  ~/.codex/config.toml [hooks] event = "command"  (ESPECULATIVO — codex não
//                  documenta um sistema de hooks equivalente hoje; lido best-effort)
//   Rules  claude: settings.json permissions.allow/deny (string[])
//          codex:  ~/.codex/config.toml [permissions] allow=[...] deny=[...] (ESPECULATIVO)
//   Tools  lista estática conhecida por CLI — informativo, não reflete a versão instalada
//   Plugins claude: ~/.claude/plugins (marketplaces/<grupo>/<plugin>/.claude-plugin/plugin.json,
//          com fallback para uma varredura genérica de 2 níveis se o layout não bater)

import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import type { SkillCli, SkillScope } from '@shared/skills'
import type { McpItem, HookItem, RuleEntry, RuleItem, ToolItem, PluginItem, InventoryKind, InventoryItem } from '@shared/inventory'

export interface InventoryDeps { home: string; projectRoot: () => string | null }

// ---------- IO tolerante (nunca lança) ----------
const readFileSafe = (p: string): string | null => { try { return readFileSync(p, 'utf8') } catch { return null } }
const isDir = (p: string): boolean => { try { return statSync(p).isDirectory() } catch { return false } }
const readDirSafe = (p: string): string[] => { try { return readdirSync(p) } catch { return [] } }

function parseJsonObj(raw: string | null): Record<string, unknown> | null {
  if (raw == null) return null
  try {
    const v: unknown = JSON.parse(raw)
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null
  } catch {
    return null
  }
}
const asObj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {})
const asArr = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])
const asStrArr = (v: unknown): string[] => asArr(v).filter((x): x is string => typeof x === 'string')

// ============================== MCPs ==============================

interface RawMcp { name: string; cli: SkillCli; scope: SkillScope }

function mcpNamesFromObj(v: unknown): string[] {
  return Object.keys(asObj(v))
}

/** Parser puro (best-effort/regex — sem dependência TOML no repo): extrai nomes de servidor
 *  de seções `[mcp_servers.<nome>]` de um config.toml do codex. Tolerante a conteúdo malformado. */
export function parseCodexMcpServerNames(raw: string): string[] {
  const names = new Set<string>()
  const re = /^\s*\[mcp_servers\.([^.\]\s]+)\]\s*$/gm
  let m: RegExpExecArray | null
  while ((m = re.exec(raw))) names.add(m[1].replace(/^"|"$/g, ''))
  return [...names]
}

function readClaudeMcps(deps: InventoryDeps): RawMcp[] {
  const out: RawMcp[] = []
  const proj = deps.projectRoot()

  const dotClaudeJson = parseJsonObj(readFileSafe(join(deps.home, '.claude.json')))
  if (dotClaudeJson) {
    for (const name of mcpNamesFromObj(dotClaudeJson.mcpServers)) out.push({ name, cli: 'claude', scope: 'user' })
    if (proj) {
      const projects = asObj(dotClaudeJson.projects)
      const projEntry = asObj(projects[proj])
      for (const name of mcpNamesFromObj(projEntry.mcpServers)) out.push({ name, cli: 'claude', scope: 'project' })
    }
  }

  const userSettings = parseJsonObj(readFileSafe(join(deps.home, '.claude', 'settings.json')))
  if (userSettings) for (const name of mcpNamesFromObj(userSettings.mcpServers)) out.push({ name, cli: 'claude', scope: 'user' })

  if (proj) {
    const mcpJson = parseJsonObj(readFileSafe(join(proj, '.mcp.json')))
    if (mcpJson) for (const name of mcpNamesFromObj(mcpJson.mcpServers)) out.push({ name, cli: 'claude', scope: 'project' })

    const projSettings = parseJsonObj(readFileSafe(join(proj, '.claude', 'settings.json')))
    if (projSettings) for (const name of mcpNamesFromObj(projSettings.mcpServers)) out.push({ name, cli: 'claude', scope: 'project' })
  }
  return out
}

function readCodexMcps(deps: InventoryDeps): RawMcp[] {
  const raw = readFileSafe(join(deps.home, '.codex', 'config.toml'))
  if (raw == null) return []
  return parseCodexMcpServerNames(raw).map((name) => ({ name, cli: 'codex' as const, scope: 'user' as const }))
}

function readGeminiMcps(deps: InventoryDeps): RawMcp[] {
  const out: RawMcp[] = []
  const userSettings = parseJsonObj(readFileSafe(join(deps.home, '.gemini', 'settings.json')))
  if (userSettings) for (const name of mcpNamesFromObj(userSettings.mcpServers)) out.push({ name, cli: 'gemini', scope: 'user' })
  const proj = deps.projectRoot()
  if (proj) {
    const projSettings = parseJsonObj(readFileSafe(join(proj, '.gemini', 'settings.json')))
    if (projSettings) for (const name of mcpNamesFromObj(projSettings.mcpServers)) out.push({ name, cli: 'gemini', scope: 'project' })
  }
  return out
}

/** Dedupe por nome: mesmo nome em CLIs diferentes agrega cli[]; scope 'project' vence 'user'
 *  quando a mesma chave aparece nos dois (visibilidade mais específica primeiro). */
export function mergeMcps(raw: RawMcp[]): McpItem[] {
  const byName = new Map<string, McpItem>()
  for (const r of raw) {
    const existing = byName.get(r.name)
    if (existing) {
      if (!existing.cli.includes(r.cli)) existing.cli.push(r.cli)
      if (r.scope === 'project') existing.scope = 'project'
    } else {
      byName.set(r.name, { kind: 'mcp', name: r.name, cli: [r.cli], scope: r.scope })
    }
  }
  return [...byName.values()].sort((a, b) => a.name.localeCompare(b.name))
}

export function readMcps(deps: InventoryDeps): McpItem[] {
  return mergeMcps([...readClaudeMcps(deps), ...readCodexMcps(deps), ...readGeminiMcps(deps)])
}

// ============================== Hooks ==============================

interface RawHookEntry { type?: unknown; command?: unknown; timeout?: unknown }
interface RawHookGroup { matcher?: unknown; hooks?: unknown }

/** Parser puro do bloco `hooks` de um settings.json do claude. Tolerante a shapes inesperados. */
export function parseClaudeHooks(hooksObj: unknown): { event: string; command: string; timeoutMs?: number }[] {
  const out: { event: string; command: string; timeoutMs?: number }[] = []
  const events = asObj(hooksObj)
  for (const [event, groupsRaw] of Object.entries(events)) {
    for (const groupRaw of asArr(groupsRaw)) {
      const group = groupRaw as RawHookGroup
      for (const hRaw of asArr(group?.hooks)) {
        const h = hRaw as RawHookEntry
        if (h?.type !== 'command' || typeof h.command !== 'string') continue
        const timeoutMs = typeof h.timeout === 'number' ? h.timeout * 1000 : undefined
        out.push({ event, command: h.command, timeoutMs })
      }
    }
  }
  return out
}

/** Extrai o corpo (linhas) de uma tabela TOML `[nome]` até a próxima linha `[...]` ou o fim
 *  do arquivo. Retorna null quando a tabela não existe. Parser de linhas, não um TOML
 *  completo — suficiente (e tolerante) para as chaves simples que lemos aqui. */
function tomlTableBody(raw: string, tableName: string): string[] | null {
  const lines = raw.split(/\r?\n/)
  const start = lines.findIndex((l) => l.trim() === `[${tableName}]`)
  if (start === -1) return null
  const body: string[] = []
  for (let i = start + 1; i < lines.length; i++) {
    if (/^\s*\[/.test(lines[i])) break
    body.push(lines[i])
  }
  return body
}

/** Best-effort/regex (ESPECULATIVO — sem sistema de hooks documentado no codex hoje):
 *  extrai pares `<event> = "<command>"` de dentro de um bloco `[hooks]` do config.toml. */
export function parseCodexHooks(raw: string): { event: string; command: string }[] {
  const body = tomlTableBody(raw, 'hooks')
  if (body == null) return []
  const out: { event: string; command: string }[] = []
  const re = /^\s*([A-Za-z0-9_-]+)\s*=\s*"([^"]*)"\s*$/
  for (const line of body) {
    const m = re.exec(line)
    if (m) out.push({ event: m[1], command: m[2] })
  }
  return out
}

function hooksFromSettingsFile(path: string, cli: SkillCli): HookItem[] {
  const settings = parseJsonObj(readFileSafe(path))
  if (!settings) return []
  return parseClaudeHooks(settings.hooks).map((h) => ({ kind: 'hook' as const, event: h.event, command: h.command, source: path, cli: [cli], timeoutMs: h.timeoutMs }))
}

export function readHooks(deps: InventoryDeps): HookItem[] {
  const out: HookItem[] = []
  out.push(...hooksFromSettingsFile(join(deps.home, '.claude', 'settings.json'), 'claude'))
  const proj = deps.projectRoot()
  if (proj) out.push(...hooksFromSettingsFile(join(proj, '.claude', 'settings.json'), 'claude'))

  const codexToml = readFileSafe(join(deps.home, '.codex', 'config.toml'))
  if (codexToml != null) {
    const codexPath = join(deps.home, '.codex', 'config.toml')
    for (const h of parseCodexHooks(codexToml)) out.push({ kind: 'hook', event: h.event, command: h.command, source: codexPath, cli: ['codex'] })
  }
  return out
}

// ============================== Rules (permissions) ==============================

/** Parser puro de `permissions.allow/deny` de um settings.json do claude. */
export function parseClaudePermissions(permissionsObj: unknown): { allow: string[]; deny: string[] } {
  const p = asObj(permissionsObj)
  return { allow: asStrArr(p.allow), deny: asStrArr(p.deny) }
}

/** Best-effort/regex (ESPECULATIVO — formato de regras do codex não documentado no repo):
 *  extrai `allow = [...]` / `deny = [...]` de um bloco `[permissions]` do config.toml. */
export function parseCodexPermissions(raw: string): { allow: string[]; deny: string[] } {
  const body = tomlTableBody(raw, 'permissions')
  if (body == null) return { allow: [], deny: [] }
  const joined = body.join('\n')
  const extract = (key: string): string[] => {
    const m = new RegExp(`^\\s*${key}\\s*=\\s*\\[([^\\]]*)\\]`, 'm').exec(joined)
    if (!m) return []
    return [...m[1].matchAll(/"([^"]*)"/g)].map((x) => x[1])
  }
  return { allow: extract('allow'), deny: extract('deny') }
}

function ruleItemFromEntries(sourceFile: string, cli: SkillCli, scope: SkillScope, allow: string[], deny: string[]): RuleItem | null {
  if (allow.length === 0 && deny.length === 0) return null
  const entries: RuleEntry[] = [
    ...allow.map((pattern) => ({ type: 'allow' as const, pattern })),
    ...deny.map((pattern) => ({ type: 'deny' as const, pattern })),
  ]
  return { kind: 'rule', sourceFile, allow: allow.length, deny: deny.length, cli, scope, entries }
}

export function readRules(deps: InventoryDeps): RuleItem[] {
  const out: RuleItem[] = []

  const userSettingsPath = join(deps.home, '.claude', 'settings.json')
  const userSettings = parseJsonObj(readFileSafe(userSettingsPath))
  if (userSettings) {
    const { allow, deny } = parseClaudePermissions(userSettings.permissions)
    const item = ruleItemFromEntries(userSettingsPath, 'claude', 'user', allow, deny)
    if (item) out.push(item)
  }

  const proj = deps.projectRoot()
  if (proj) {
    const projSettingsPath = join(proj, '.claude', 'settings.json')
    const projSettings = parseJsonObj(readFileSafe(projSettingsPath))
    if (projSettings) {
      const { allow, deny } = parseClaudePermissions(projSettings.permissions)
      const item = ruleItemFromEntries(projSettingsPath, 'claude', 'project', allow, deny)
      if (item) out.push(item)
    }
  }

  const codexPath = join(deps.home, '.codex', 'config.toml')
  const codexToml = readFileSafe(codexPath)
  if (codexToml != null) {
    const { allow, deny } = parseCodexPermissions(codexToml)
    const item = ruleItemFromEntries(codexPath, 'codex', 'user', allow, deny)
    if (item) out.push(item)
  }

  return out
}

// ============================== Tools (lista estática, informativo) ==============================

const CLAUDE_TOOLS: { name: string; description: string }[] = [
  { name: 'Bash', description: 'executa comandos de shell' },
  { name: 'Read', description: 'lê arquivos do disco' },
  { name: 'Edit', description: 'edita um arquivo existente (find/replace)' },
  { name: 'Write', description: 'cria/sobrescreve um arquivo' },
  { name: 'Glob', description: 'busca arquivos por padrão de nome' },
  { name: 'Grep', description: 'busca conteúdo em arquivos (ripgrep)' },
  { name: 'WebFetch', description: 'busca o conteúdo de uma URL' },
  { name: 'WebSearch', description: 'pesquisa na web' },
  { name: 'NotebookEdit', description: 'edita células de notebooks Jupyter' },
  { name: 'TodoWrite', description: 'gerencia a lista de tarefas da sessão' },
  { name: 'Task', description: 'despacha um subagente para uma tarefa' },
]

const CODEX_TOOLS: { name: string; description: string }[] = [
  { name: 'shell', description: 'executa comandos de shell (exec)' },
  { name: 'apply_patch', description: 'edita arquivos via diff estruturado' },
]

const GEMINI_TOOLS: { name: string; description: string }[] = [
  { name: 'read_file', description: 'lê um arquivo do disco' },
  { name: 'write_file', description: 'cria/sobrescreve um arquivo' },
  { name: 'edit', description: 'edita um arquivo existente' },
  { name: 'glob', description: 'busca arquivos por padrão de nome' },
  { name: 'grep', description: 'busca conteúdo em arquivos' },
  { name: 'run_shell_command', description: 'executa comandos de shell' },
  { name: 'web_fetch', description: 'busca o conteúdo de uma URL' },
  { name: 'web_search', description: 'pesquisa na web' },
]

const TOOLS_BY_CLI: Record<SkillCli, { name: string; description: string }[]> = {
  claude: CLAUDE_TOOLS,
  codex: CODEX_TOOLS,
  gemini: GEMINI_TOOLS,
}

/** Estático — não faz IO; lista conhecida por CLI (informativo, pode não refletir a
 *  versão instalada). Dedupe por nome caso dois CLIs coincidentemente usem o mesmo nome. */
export function readTools(): ToolItem[] {
  const byName = new Map<string, ToolItem>()
  for (const cli of Object.keys(TOOLS_BY_CLI) as SkillCli[]) {
    for (const t of TOOLS_BY_CLI[cli]) {
      const existing = byName.get(t.name)
      if (existing) {
        if (!existing.cli.includes(cli)) existing.cli.push(cli)
      } else {
        byName.set(t.name, { kind: 'tool', name: t.name, description: t.description, cli: [cli] })
      }
    }
  }
  return [...byName.values()].sort((a, b) => a.name.localeCompare(b.name))
}

// ============================== Plugins ==============================

interface PluginManifest { name?: unknown; description?: unknown }

function readPluginManifest(dir: string): PluginManifest | null {
  const candidates = [join(dir, '.claude-plugin', 'plugin.json'), join(dir, 'plugin.json')]
  for (const p of candidates) {
    const parsed = parseJsonObj(readFileSafe(p))
    if (parsed) return parsed
  }
  return null
}

function pluginItemFor(dir: string, fallbackName: string, group: string): PluginItem {
  const manifest = readPluginManifest(dir)
  const name = typeof manifest?.name === 'string' ? manifest.name : fallbackName
  const description = typeof manifest?.description === 'string' ? manifest.description : ''
  return { kind: 'plugin', name, description, group, cli: ['claude'] }
}

/** Layout oficial (marketplaces/<grupo>/<plugin>/.claude-plugin/plugin.json). Ausente/vazio
 *  → null para o caller cair no fallback genérico (layout muda entre versões do claude). */
function readPluginsFromMarketplaces(root: string): PluginItem[] | null {
  const marketplacesDir = join(root, 'marketplaces')
  if (!isDir(marketplacesDir)) return null
  const out: PluginItem[] = []
  for (const group of readDirSafe(marketplacesDir)) {
    const groupDir = join(marketplacesDir, group)
    if (!isDir(groupDir)) continue
    for (const entry of readDirSafe(groupDir)) {
      if (entry === 'node_modules' || entry === '.claude-plugin') continue
      const pluginDir = join(groupDir, entry)
      if (!isDir(pluginDir)) continue
      out.push(pluginItemFor(pluginDir, entry, group))
    }
  }
  return out
}

/** Fallback genérico (layout desconhecido/especulativo): 2 níveis de diretório sob
 *  ~/.claude/plugins/<grupo>/<plugin>, sem exigir manifesto. */
function readPluginsGeneric(root: string): PluginItem[] {
  const out: PluginItem[] = []
  for (const group of readDirSafe(root)) {
    if (group === 'node_modules' || group === 'marketplaces' || group === 'config.json') continue
    const groupDir = join(root, group)
    if (!isDir(groupDir)) continue
    for (const entry of readDirSafe(groupDir)) {
      if (entry === 'node_modules') continue
      const pluginDir = join(groupDir, entry)
      if (!isDir(pluginDir)) continue
      out.push(pluginItemFor(pluginDir, entry, group))
    }
  }
  return out
}

export function readPlugins(deps: InventoryDeps): PluginItem[] {
  const root = join(deps.home, '.claude', 'plugins')
  if (!isDir(root)) return []
  const fromMarketplaces = readPluginsFromMarketplaces(root)
  if (fromMarketplaces && fromMarketplaces.length > 0) return fromMarketplaces
  return readPluginsGeneric(root)
}

// ============================== dispatcher ==============================

export function readInventory(kind: InventoryKind, deps: InventoryDeps): InventoryItem[] {
  switch (kind) {
    case 'mcps': return readMcps(deps)
    case 'hooks': return readHooks(deps)
    case 'rules': return readRules(deps)
    case 'tools': return readTools()
    case 'plugins': return readPlugins(deps)
  }
}
