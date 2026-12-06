// core (marketplace unificado) — roteia instalação/desinstalação por CatalogItem.type.
// skill: delega para installer.ts (inalterado). agent: 1 arquivo .md no dir de agentes do
// CLI (mesmo staging→rename atômico + marker managed-by:maestro do installer). hook: merge
// no settings.json do CLI (hooks{event->[...]}), com backup (.maestro-bak) + marker por
// entrada (_maestroId) para permitir undo/uninstall sem apagar hooks pré-existentes do usuário.
// F8 (MCP install) — mcp: mesmo molde do hook (backup .maestro-bak + marker `_maestroId` por
// servidor, undo idempotente), mas o alvo é o config MCP do CLI: claude/gemini fazem merge
// num mapa `mcpServers` em JSON; codex faz merge textual num bloco TOML `[mcp_servers.<id>]`
// (sem lib TOML no repo — regex/tolerante, mesmo espírito de
// catalog/inventory.ts:parseCodexMcpServerNames). Ver seção "mcp" no fim do arquivo.

import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync, copyFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { z } from 'zod'
import type { CatalogItem, CatalogItemType, SkillCli } from '@shared/skills'
import { catalogItemType } from '@shared/skills'
import type { Recipe, RecipeInput } from '@shared/recipes'
import { catalogItemSchema, recipeInputSchema } from '@shared/schemas'
import { adapterFor } from '../skills/cliAdapters'
import { installSkill, uninstallSkill, safeRel, injectMarker } from '../skills/installer'
import { hasMaestroMarker } from '../skills/scanner'

// F8 (Harness automático §7.1) — receita não pertence a um CLI (é dado que o Maestro
// executa, não config de um CLI). A store concreta (electron-store, main/recipes/
// recipesStore.ts) é injetada pelo caller (main/index.ts já tem um singleton `recipes`) —
// installByType.ts continua testável sem Electron: os testes passam um fake em memória que
// satisfaz esta interface estrutural (mesmo formato de RecipesStore.get/save/delete).
export interface RecipesStoreLike {
  get(id: string): Recipe | null
  save(input: RecipeInput): Recipe
  delete(id: string): boolean
}

export interface InstallCatalogItemInput {
  item: CatalogItem
  files: { rel: string; content: Buffer }[]
  cli: SkillCli
  home: string
  recipes?: RecipesStoreLike
}

export interface InstallCatalogItemResult { path: string }

function assertItemId(id: string): void {
  if (!catalogItemSchema.shape.id.safeParse(id).success || safeRel(id) == null) throw new Error('id de catálogo inválido')
}

export function installCatalogItem(input: InstallCatalogItemInput): InstallCatalogItemResult {
  assertItemId(input.item.id)
  const type = catalogItemType(input.item)
  switch (type) {
    case 'skill': return installSkillItem(input)
    case 'agent': return installAgentItem(input)
    case 'hook': return installHookItem(input)
    case 'mcp': return installMcpItem(input)
    case 'recipe': return installRecipeItem(input)
  }
}

export function uninstallCatalogItem(input: { type: CatalogItemType | undefined; id: string; cli: SkillCli; home: string; recipes?: RecipesStoreLike }): void {
  assertItemId(input.id)
  const type = input.type ?? 'skill'
  switch (type) {
    case 'skill':
      // skill uninstall segue o fluxo existente (scanner resolve o path) — ver index.ts
      // skillsUninstall; esta rota só existe para completude de API, não é o caminho usado hoje.
      const dir = join(adapterFor(input.cli).installDir(input.home), input.id)
      const skill = join(dir, 'SKILL.md')
      if (existsSync(skill) && hasMaestroMarker(readFileSync(skill, 'utf8'))) uninstallSkill(dir)
      return
    case 'agent':
      uninstallAgentItem(input.id, input.cli, input.home)
      return
    case 'hook':
      uninstallHookItem(input.id, input.home)
      return
    case 'mcp':
      uninstallMcpItem(input.id, input.cli, input.home)
      return
    case 'recipe':
      uninstallRecipeItem(input.id, input.recipes)
      return
  }
}

// Presença "instalado" por tipo, por CLI — usado pelo catalog_search/Marketplace para o
// badge INSTALADO. skill NÃO é resolvido aqui (o SkillScanner já cobre, via index.ts);
// agent = arquivo <id>.md com marker do Maestro no agentsDir; hook = grupo com _maestroId
// no settings.json; mcp = servidor com marker _maestroId no config MCP do CLI (JSON para
// claude/gemini, bloco TOML marcado por comentário para codex). Só checa os CLIs declarados
// como compatíveis pelo item.
export function installedClisForCatalogItem(item: CatalogItem, home: string, recipes?: RecipesStoreLike): SkillCli[] {
  const type = catalogItemType(item)
  if (type === 'skill') return [] // resolvido pelo scanner (index.ts)
  // recipe não pertence a nenhum CLI (ver installRecipeItem) — "instalado" é uma pergunta
  // pro RecipesStore, não por CLI; devolve todos os clis declarados quando presente, para
  // o badge acender independente de qual CLI o painel tem selecionado como alvo.
  if (type === 'recipe') return recipeInstalled(item.id, recipes) ? [...item.clis] : []
  const out: SkillCli[] = []
  for (const cli of item.clis) {
    if (type === 'agent') {
      const dir = adapterFor(cli).agentsDir(home)
      if (!dir) continue
      const dest = join(dir, `${item.id}.md`)
      if (!existsSync(dest)) continue
      try { if (hasMaestroMarker(readFileSync(dest, 'utf8'))) out.push(cli) } catch { /* ilegível → ausente */ }
    } else if (type === 'hook') {
      if (cli !== 'claude') continue
      const settingsPath = join(home, '.claude', 'settings.json')
      if (!existsSync(settingsPath)) continue
      if (hookInstalled(item.id, settingsPath)) out.push(cli)
    } else {
      // mcp
      if (mcpInstalledFor(item.id, cli, home)) out.push(cli)
    }
  }
  return out
}

/** true se algum grupo de hook no settings.json carrega o marker _maestroId === itemId. */
function hookInstalled(itemId: string, settingsPath: string): boolean {
  let settings: Record<string, unknown>
  try { settings = readSettingsObj(settingsPath) } catch { return false }
  const hooks = isObj(settings.hooks) ? (settings.hooks as Record<string, unknown>) : {}
  for (const event of Object.keys(hooks)) {
    const list = Array.isArray(hooks[event]) ? (hooks[event] as unknown[]) : []
    if (list.some((g) => isObj(g) && g[MAESTRO_HOOK_TAG] === itemId)) return true
  }
  return false
}

// ============================== skill (inalterado) ==============================

function installSkillItem({ item, files, cli, home }: InstallCatalogItemInput): InstallCatalogItemResult {
  const targetDir = adapterFor(cli).installDir(home)
  return installSkill({ id: item.id, files, targetDir })
}

// ============================== agent ==============================
// 1 arquivo .md por agente (claude: ~/.claude/agents/<id>.md) — mesmo espírito do SKILL.md:
// marker managed-by injetado, staging→rename atômico (staging fica no mesmo dir/volume),
// recusa sobrescrever arquivo pré-existente sem o marker.

function pickAgentFile(item: CatalogItem, files: { rel: string; content: Buffer }[]): { rel: string; content: Buffer } {
  const md = files.find((f) => safeRel(f.rel) != null && f.rel.toLowerCase().endsWith('.md'))
  if (!md) throw new Error(`item de agente "${item.id}" não tem um arquivo .md válido`)
  return md
}

function installAgentItem({ item, files, cli, home }: InstallCatalogItemInput): InstallCatalogItemResult {
  const dir = adapterFor(cli).agentsDir(home)
  if (!dir) throw new Error(`instalação de agente ainda não é suportada para "${cli}"`)
  const file = pickAgentFile(item, files)
  mkdirSync(dir, { recursive: true })
  const dest = join(dir, `${item.id}.md`)

  if (existsSync(dest)) {
    let existingRaw = ''
    try { existingRaw = readFileSync(dest, 'utf8') } catch { /* ilegível — trata como estranho */ }
    if (!hasMaestroMarker(existingRaw)) {
      throw new Error('agente não gerenciado pelo Maestro — remova manualmente para substituir')
    }
  }

  const staging = join(dir, `.maestro-staging-${item.id}.md`)
  rmSync(staging, { force: true })
  try {
    writeFileSync(staging, injectMarker(file.content))
  } catch (e) {
    rmSync(staging, { force: true })
    throw e
  }
  rmSync(dest, { force: true })
  renameSync(staging, dest)
  return { path: dest }
}

function uninstallAgentItem(id: string, cli: SkillCli, home: string): void {
  const dir = adapterFor(cli).agentsDir(home)
  if (!dir) return
  const path = join(dir, `${id}.md`)
  if (existsSync(path) && hasMaestroMarker(readFileSync(path, 'utf8'))) rmSync(path, { force: true })
}

// ============================== hook ==============================
// merge em settings.json do CLI (claude: hooks{event -> [{matcher?, hooks:[{type,command,
// timeout?}]}]}). Cada grupo instalado pelo Maestro leva um marker `_maestroId` (nome de
// campo extra, ignorado pelo consumidor de hooks do CLI) — permite achar/substituir/remover
// exatamente a entrada instalada sem tocar em hooks pré-existentes do usuário. Backup do
// arquivo original em `<settings>.maestro-bak` antes da primeira escrita; ao remover a
// última entrada gerenciada, restaura o backup (e o apaga) — undo completo.

const MAESTRO_HOOK_TAG = '_maestroId'
const BACKUP_SUFFIX = '.maestro-bak'
// sentinela: settings.json não existia antes da 1ª instalação — restaurar = apagar o arquivo.
const ABSENT_SENTINEL = ''

export const hookDefSchema = z.object({
  event: z.string().min(1),
  matcher: z.string().optional(),
  hooks: z.array(z.object({
    type: z.literal('command'),
    command: z.string().min(1),
    timeout: z.number().int().positive().optional(),
  })).min(1),
})
export type HookDef = z.infer<typeof hookDefSchema>

function isObj(v: unknown): v is Record<string, unknown> {
  return v != null && typeof v === 'object' && !Array.isArray(v)
}

function readSettingsObj(path: string): Record<string, unknown> {
  try {
    const raw = readFileSync(path, 'utf8')
    const parsed: unknown = JSON.parse(raw)
    if (!isObj(parsed)) throw new Error('objeto JSON esperado')
    return parsed
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return {}
    throw new Error('configuração JSON inválida ou ilegível', { cause: e })
  }
}

function writeSettingsObj(path: string, obj: Record<string, unknown>): void {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, `${JSON.stringify(obj, null, 2)}\n`)
}

function ensureBackup(settingsPath: string): void {
  const bak = settingsPath + BACKUP_SUFFIX
  if (existsSync(bak)) return
  mkdirSync(dirname(bak), { recursive: true })
  if (existsSync(settingsPath)) {
    copyFileSync(settingsPath, bak)
  } else {
    writeFileSync(bak, ABSENT_SENTINEL)
  }
}

function restoreFromBackup(settingsPath: string): void {
  const bak = settingsPath + BACKUP_SUFFIX
  if (!existsSync(bak)) return
  const content = readFileSync(bak, 'utf8')
  if (content === ABSENT_SENTINEL) {
    rmSync(settingsPath, { force: true })
  } else {
    writeFileSync(settingsPath, content)
  }
  rmSync(bak, { force: true })
}

function finishJsonRemoval(path: string, settings: Record<string, unknown>, key: string, remaining: boolean): void {
  const backup = path + BACKUP_SUFFIX
  if (!remaining && existsSync(backup)) {
    try {
      const raw = readFileSync(backup, 'utf8')
      const original: unknown = raw === ABSENT_SENTINEL ? {} : JSON.parse(raw)
      if (isObj(original)) {
        // Preserve original formatting when undo leaves the same settings.
        const normalized = { ...original }
        if (isObj(normalized[key]) && !Object.keys(normalized[key]).length && !(key in settings)) delete normalized[key]
        if (isDeepStrictEqual(settings, normalized)) { restoreFromBackup(path); return }
      }
    } catch { /* keep the current settings if the backup isn't readable */ }
  }
  writeSettingsObj(path, settings)
  if (!remaining) rmSync(backup, { force: true })
}

function pickHookDefFile(item: CatalogItem, files: { rel: string; content: Buffer }[]): HookDef {
  const jsonFile = files.find((f) => safeRel(f.rel) != null && f.rel.toLowerCase().endsWith('.json'))
  if (!jsonFile) throw new Error(`item de hook "${item.id}" não tem um arquivo .json de definição`)
  let raw: unknown
  try {
    raw = JSON.parse(jsonFile.content.toString('utf8'))
  } catch {
    throw new Error(`item de hook "${item.id}": JSON de definição inválido`)
  }
  const parsed = hookDefSchema.safeParse(raw)
  if (!parsed.success) throw new Error(`item de hook "${item.id}": definição inválida — ${parsed.error.issues[0]?.message ?? 'formato inesperado'}`)
  return parsed.data
}

function hookSettingsPath(cli: SkillCli, home: string): string {
  if (cli !== 'claude') throw new Error(`instalação de hook ainda não é suportada para "${cli}"`)
  return join(home, '.claude', 'settings.json')
}

/** Merge idempotente: reinstalar o mesmo id SUBSTITUI o grupo (não duplica). Preserva
 *  todos os demais eventos/grupos existentes (do usuário ou de outros itens do Maestro). */
export function mergeHookIntoSettings(itemId: string, def: HookDef, settingsPath: string): void {
  assertItemId(itemId)
  const settings = readSettingsObj(settingsPath)
  ensureBackup(settingsPath)
  const hooks = isObj(settings.hooks) ? { ...(settings.hooks as Record<string, unknown>) } : {}
  const list = Array.isArray(hooks[def.event]) ? [...(hooks[def.event] as unknown[])] : []
  const group: Record<string, unknown> = { ...(def.matcher ? { matcher: def.matcher } : {}), hooks: def.hooks, [MAESTRO_HOOK_TAG]: itemId }
  const idx = list.findIndex((g) => isObj(g) && g[MAESTRO_HOOK_TAG] === itemId)
  if (idx >= 0) list[idx] = group
  else list.push(group)
  settings.hooks = { ...hooks, [def.event]: list }
  writeSettingsObj(settingsPath, settings)
}

/** Remove só a entrada marcada com itemId; se for a última entrada gerenciada pelo Maestro
 *  em todo o settings.json, restaura o backup (undo completo) em vez de reescrever. */
export function removeHookFromSettings(itemId: string, settingsPath: string): void {
  assertItemId(itemId)
  if (!existsSync(settingsPath)) return
  const settings = readSettingsObj(settingsPath)
  const hooks = isObj(settings.hooks) ? { ...(settings.hooks as Record<string, unknown>) } : {}
  let removed = false
  for (const [event, list] of Object.entries(hooks)) {
    if (!Array.isArray(list)) continue
    const filtered = list.filter((g) => !(isObj(g) && g[MAESTRO_HOOK_TAG] === itemId))
    if (list.length === filtered.length) continue
    removed = true
    if (filtered.length > 0) hooks[event] = filtered
    else delete hooks[event]
  }
  if (!removed) return
  const remaining = Object.values(hooks).some((groups) =>
    Array.isArray(groups) && groups.some((g) => isObj(g) && Object.hasOwn(g, MAESTRO_HOOK_TAG)))
  if (Object.keys(hooks).length) settings.hooks = hooks
  else delete settings.hooks
  finishJsonRemoval(settingsPath, settings, 'hooks', remaining)
}

function installHookItem({ item, files, cli, home }: InstallCatalogItemInput): InstallCatalogItemResult {
  const settingsPath = hookSettingsPath(cli, home)
  const def = pickHookDefFile(item, files)
  mergeHookIntoSettings(item.id, def, settingsPath)
  return { path: settingsPath }
}

function uninstallHookItem(id: string, home: string): void {
  const settingsPath = join(home, '.claude', 'settings.json')
  removeHookFromSettings(id, settingsPath)
}

// ============================== mcp ==============================
// merge no config MCP do CLI (mesmo espírito do hook: backup .maestro-bak + marker
// `_maestroId` por servidor, undo idempotente restaurando o backup quando a última entrada
// gerenciada é removida). Formato do item: um único arquivo <algo>.json na raiz do item —
// { transport: 'stdio', command, args?, env? } ou { transport: 'http', url, headers? }.
// AVISO DE SEGURANÇA: instalar um mcp registra um processo (stdio) ou endpoint (http) que o
// CLI passa a executar/chamar a cada sessão — a UI (MarketplacePanel) exibe um aviso antes
// de confirmar a instalação; aqui só cuidamos do merge em si.
//
// claude  → ~/.claude.json, mapa `mcpServers` (chave = item.id). stdio: {command,args?,env?}.
//           http: {type:'http', url, headers?} (formato do Claude Code p/ Streamable HTTP).
// gemini  → ~/.gemini/settings.json, mapa `mcpServers`. stdio igual ao claude. http usa
//           `httpUrl` (mesma convenção já usada por mergeGemini em src/main/mcp/inject.ts).
// codex   → ~/.codex/config.toml, tabela `[mcp_servers.<id>]`, agora stdio E http/sse —
//           servidor remoto documentado oficialmente (developers.openai.com/codex/mcp, hoje
//           learn.chatgpt.com/docs/extend/mcp): `url` + `http_headers` (inline table, valores
//           LITERAIS — não há expansão de `${VAR}` nessa chave, só `bearer_token_env_var` cobre
//           env; fora do escopo do Maestro, que nunca grava segredos). Por isso a única recusa
//           residual é um header com placeholder `${...}` (ver assertCodexHttpHeadersLiteral).
//           Sempre inline table — nunca subtabela `[mcp_servers.<id>.x]` (stripCodexMcpBlock só
//           remove até a próxima linha `[` top-level; uma subtabela órfã quebraria o uninstall).
//
// Escopo: só config USER-level do CLI (claude ~/.claude.json, gemini ~/.gemini/settings.json,
// codex ~/.codex/config.toml). Escopo project (claude .mcp.json / gemini .gemini/settings.json
// no cwd; codex não tem config de projeto) NÃO é coberto aqui — iteração futura, exige `scope`
// no IPC catalog_install (ver REGISTRY-INTEGRATION.md §7.2). inventory.ts lê project só para
// exibição; não decorre disso que install cubra project.

export const mcpDefSchema = z.discriminatedUnion('transport', [
  z.object({
    transport: z.literal('stdio'),
    command: z.string().min(1),
    args: z.array(z.string()).optional(),
    env: z.record(z.string(), z.string()).optional(),
  }),
  z.object({
    transport: z.literal('http'),
    url: z.string().min(1),
    headers: z.record(z.string(), z.string()).optional(),
  }),
])
export type McpDef = z.infer<typeof mcpDefSchema>

function pickMcpDefFile(item: CatalogItem, files: { rel: string; content: Buffer }[]): McpDef {
  const jsonFile = files.find((f) => safeRel(f.rel) != null && f.rel.toLowerCase().endsWith('.json'))
  if (!jsonFile) throw new Error(`item de mcp "${item.id}" não tem um arquivo .json de definição`)
  let raw: unknown
  try {
    raw = JSON.parse(jsonFile.content.toString('utf8'))
  } catch {
    throw new Error(`item de mcp "${item.id}": JSON de definição inválido`)
  }
  const parsed = mcpDefSchema.safeParse(raw)
  if (!parsed.success) throw new Error(`item de mcp "${item.id}": definição inválida — ${parsed.error.issues[0]?.message ?? 'formato inesperado'}`)
  return parsed.data
}

function claudeMcpConfigPath(home: string): string { return join(home, '.claude.json') }
function geminiMcpConfigPath(home: string): string { return join(home, '.gemini', 'settings.json') }
function codexMcpConfigPath(home: string): string { return join(home, '.codex', 'config.toml') }

function jsonMcpServerEntry(def: McpDef, itemId: string, cli: 'claude' | 'gemini'): Record<string, unknown> {
  if (def.transport === 'stdio') {
    return {
      command: def.command,
      ...(def.args && def.args.length > 0 ? { args: def.args } : {}),
      ...(def.env && Object.keys(def.env).length > 0 ? { env: def.env } : {}),
      [MAESTRO_HOOK_TAG]: itemId,
    }
  }
  const headers = def.headers && Object.keys(def.headers).length > 0 ? { headers: def.headers } : {}
  return cli === 'gemini'
    ? { httpUrl: def.url, ...headers, [MAESTRO_HOOK_TAG]: itemId }
    : { type: 'http', url: def.url, ...headers, [MAESTRO_HOOK_TAG]: itemId }
}

/** Merge idempotente num mapa `mcpServers` em JSON (claude ~/.claude.json, gemini
 *  ~/.gemini/settings.json). Recusa sobrescrever uma entrada pré-existente com o mesmo nome
 *  que não foi criada pelo Maestro (mesmo espírito da recusa do installAgentItem). */
export function mergeMcpIntoJson(itemId: string, def: McpDef, settingsPath: string, cli: 'claude' | 'gemini'): void {
  assertItemId(itemId)
  const settings = readSettingsObj(settingsPath)
  const servers = isObj(settings.mcpServers) ? { ...(settings.mcpServers as Record<string, unknown>) } : {}
  const existing = servers[itemId]
  if (isObj(existing) && existing[MAESTRO_HOOK_TAG] !== itemId) {
    throw new Error(`servidor mcp "${itemId}" já existe na configuração e não foi instalado pelo Maestro — remova manualmente para substituir`)
  }
  ensureBackup(settingsPath)
  servers[itemId] = jsonMcpServerEntry(def, itemId, cli)
  settings.mcpServers = servers
  writeSettingsObj(settingsPath, settings)
}

/** Remove só o servidor marcado com itemId; se for a última entrada gerenciada pelo Maestro
 *  neste arquivo, restaura o backup (undo completo) em vez de reescrever. */
export function removeMcpFromJson(itemId: string, settingsPath: string): void {
  assertItemId(itemId)
  if (!existsSync(settingsPath)) return
  const settings = readSettingsObj(settingsPath)
  const servers = isObj(settings.mcpServers) ? { ...(settings.mcpServers as Record<string, unknown>) } : {}
  const entry = servers[itemId]
  if (!isObj(entry) || entry[MAESTRO_HOOK_TAG] !== itemId) return
  delete servers[itemId]
  const remaining = Object.values(servers).some((v) => isObj(v) && Object.hasOwn(v, MAESTRO_HOOK_TAG))
  if (Object.keys(servers).length > 0) settings.mcpServers = servers
  else delete settings.mcpServers
  finishJsonRemoval(settingsPath, settings, 'mcpServers', remaining)
}

// --- codex (TOML textual — sem lib TOML no repo) ---

function tomlString(s: string): string { return JSON.stringify(s) } // basic string do TOML aceita o escaping do JSON p/ texto comum
function tomlArray(items: string[]): string { return `[${items.map(tomlString).join(', ')}]` }
function tomlKey(k: string): string { return /^[A-Za-z0-9_-]+$/.test(k) ? k : tomlString(k) }
function tomlInlineTable(obj: Record<string, string>): string {
  return `{ ${Object.entries(obj).map(([k, v]) => `${tomlKey(k)} = ${tomlString(v)}`).join(', ')} }`
}

const codexMcpHeaderRe = (itemId: string): RegExp => new RegExp(`^\\[mcp_servers\\.${itemId}\\]`)
const codexMcpMarkerRe = (itemId: string): RegExp => new RegExp(`^\\[mcp_servers\\.${itemId}\\]\\s*#\\s*_maestroId=${itemId}\\s*$`)
const CODEX_MCP_ANY_MARKER_RE = /#\s*_maestroId=[a-z0-9][a-z0-9-]*\s*$/

/** true se algum valor de header carrega um placeholder de env (`${VAR}`) — http_headers do
 *  codex é literal-only (env-header seria `env_http_headers`, fora do escopo aqui). */
function hasEnvPlaceholderHeader(headers: Record<string, string> | undefined): boolean {
  return !!headers && Object.values(headers).some((v) => v.includes('${'))
}

function assertCodexHttpHeadersLiteral(def: Extract<McpDef, { transport: 'http' }>): void {
  if (hasEnvPlaceholderHeader(def.headers)) {
    throw new Error('servidor mcp com header contendo placeholder de variável de ambiente ("${...}") não é suportado para "codex" — http_headers do codex aceita só valores literais (env-header exigiria env_http_headers, fora do escopo); instale em claude/gemini ou remova o placeholder')
  }
}

function codexMcpBlock(itemId: string, def: McpDef): string {
  const lines = [`[mcp_servers.${itemId}] # _maestroId=${itemId}`]
  if (def.transport === 'stdio') {
    lines.push(`command = ${tomlString(def.command)}`)
    if (def.args && def.args.length > 0) lines.push(`args = ${tomlArray(def.args)}`)
    if (def.env && Object.keys(def.env).length > 0) lines.push(`env = ${tomlInlineTable(def.env)}`)
  } else {
    lines.push(`url = ${tomlString(def.url)}`)
    if (def.headers && Object.keys(def.headers).length > 0) lines.push(`http_headers = ${tomlInlineTable(def.headers)}`)
  }
  return `${lines.join('\n')}\n`
}

/** Remove a tabela `[mcp_servers.<itemId>]` (linha de cabeçalho até a próxima linha de
 *  tabela top-level `[...]` ou o fim do arquivo) — texto puro/tolerante, mesmo espírito de
 *  tomlTableBody em catalog/inventory.ts. Ausente → devolve o texto inalterado. */
function stripCodexMcpBlock(raw: string, itemId: string): string {
  const lines = raw.split(/\r?\n/)
  const headerRe = codexMcpMarkerRe(itemId)
  const start = lines.findIndex((l) => headerRe.test(l.trim()))
  if (start === -1) return raw
  let end = start + 1
  while (end < lines.length && !/^\s*\[/.test(lines[end])) end++
  lines.splice(start, end - start)
  return lines.join('\n')
}

/** true se algum servidor no arquivo (qualquer id) ainda carrega o marker do Maestro. */
function codexHasAnyManaged(raw: string): boolean {
  return raw.split(/\r?\n/).some((l) => CODEX_MCP_ANY_MARKER_RE.test(l.trim()))
}

export function mergeMcpIntoCodexToml(itemId: string, def: McpDef, tomlPath: string): void {
  assertItemId(itemId)
  const existingRaw = existsSync(tomlPath) ? readFileSync(tomlPath, 'utf8') : ''
  const hasUnmanagedSameName = existingRaw
    .split(/\r?\n/)
    .some((l) => codexMcpHeaderRe(itemId).test(l.trim()) && !codexMcpMarkerRe(itemId).test(l.trim()))
  if (hasUnmanagedSameName) {
    throw new Error(`servidor mcp "${itemId}" já existe em ${tomlPath} e não foi instalado pelo Maestro — remova manualmente para substituir`)
  }
  ensureBackup(tomlPath)
  const withoutOld = stripCodexMcpBlock(existingRaw, itemId).replace(/\n*$/, '')
  const next = withoutOld.length > 0 ? `${withoutOld}\n\n${codexMcpBlock(itemId, def)}` : codexMcpBlock(itemId, def)
  mkdirSync(dirname(tomlPath), { recursive: true })
  writeFileSync(tomlPath, next)
}

export function removeMcpFromCodexToml(itemId: string, tomlPath: string): void {
  assertItemId(itemId)
  if (!existsSync(tomlPath)) return
  const raw = readFileSync(tomlPath, 'utf8')
  const next = stripCodexMcpBlock(raw, itemId)
  if (next === raw) return
  const remaining = codexHasAnyManaged(next)
  const backup = tomlPath + BACKUP_SUFFIX
  if (!remaining && existsSync(backup)) {
    const original = readFileSync(backup, 'utf8')
    if (next.replace(/\r\n/g, '\n').trimEnd() === original.replace(/\r\n/g, '\n').trimEnd()) {
      restoreFromBackup(tomlPath)
      return
    }
  }
  writeFileSync(tomlPath, next)
  if (!remaining) rmSync(backup, { force: true })
}

// --- dispatcher por CLI ---

function installMcpItem({ item, files, cli, home }: InstallCatalogItemInput): InstallCatalogItemResult {
  const def = pickMcpDefFile(item, files)
  if (cli === 'claude') {
    const path = claudeMcpConfigPath(home)
    mergeMcpIntoJson(item.id, def, path, 'claude')
    return { path }
  }
  if (cli === 'gemini') {
    const path = geminiMcpConfigPath(home)
    mergeMcpIntoJson(item.id, def, path, 'gemini')
    return { path }
  }
  // codex
  if (def.transport === 'http') assertCodexHttpHeadersLiteral(def)
  const path = codexMcpConfigPath(home)
  mergeMcpIntoCodexToml(item.id, def, path)
  return { path }
}

function uninstallMcpItem(id: string, cli: SkillCli, home: string): void {
  if (cli === 'claude') { removeMcpFromJson(id, claudeMcpConfigPath(home)); return }
  if (cli === 'gemini') { removeMcpFromJson(id, geminiMcpConfigPath(home)); return }
  removeMcpFromCodexToml(id, codexMcpConfigPath(home)) // codex
}

function jsonMcpHasMarker(path: string, itemId: string): boolean {
  if (!existsSync(path)) return false
  let settings: Record<string, unknown>
  try { settings = readSettingsObj(path) } catch { return false }
  const servers = isObj(settings.mcpServers) ? (settings.mcpServers as Record<string, unknown>) : {}
  const entry = servers[itemId]
  return isObj(entry) && entry[MAESTRO_HOOK_TAG] === itemId
}

function codexMcpHasMarker(path: string, itemId: string): boolean {
  if (!existsSync(path)) return false
  let raw: string
  try { raw = readFileSync(path, 'utf8') } catch { return false }
  const markerRe = codexMcpMarkerRe(itemId)
  return raw.split(/\r?\n/).some((l) => markerRe.test(l.trim()))
}

function mcpInstalledFor(itemId: string, cli: SkillCli, home: string): boolean {
  if (cli === 'claude') return jsonMcpHasMarker(claudeMcpConfigPath(home), itemId)
  if (cli === 'gemini') return jsonMcpHasMarker(geminiMcpConfigPath(home), itemId)
  return codexMcpHasMarker(codexMcpConfigPath(home), itemId) // codex
}

// ============================== recipe ==============================
// Instalar type=recipe grava a receita no RecipesStore do usuário (não é config de CLI —
// `cli`/`home` são ignorados aqui, ver InstallCatalogItemInput). Formato do item: um único
// arquivo <algo>.json na raiz do item, validado por recipeInputSchema (mesmo schema do
// canal recipe:save — um recipe.json de marketplace é o mesmo shape que o usuário edita no
// wizard). Idempotência/undo sem marker dedicado: o id gravado no RecipesStore é sempre
// `mkt-<item.id>` — prefixo determinístico que nunca colide com `builtin-*` (receitas da
// casa) nem com o randomUUID() das receitas próprias do usuário (RecipesStore.save), então
// reinstalar (upsert pelo mesmo id) e desinstalar (delete pelo mesmo id) são simétricos e
// nunca tocam numa receita que o usuário criou à mão.
//
// Desvio do design (§7.1, "id prefixado pela fonte <registryId>-<itemId>"): o índice
// mesclado do MultiRegistry (multiRegistry.ts) não carrega o id da fonte de origem por item
// (dedup por id plano, "primeira fonte declarada vence") — não há `registryId` disponível
// aqui para compor o prefixo. `mkt-` cumpre a mesma garantia de não-colisão com um dado que
// de fato existe neste ponto do pipeline.

function recipeMarketplaceId(itemId: string): string { return `mkt-${itemId}` }

function pickRecipeDefInput(item: CatalogItem, files: { rel: string; content: Buffer }[]): RecipeInput {
  const jsonFile = files.find((f) => safeRel(f.rel) != null && f.rel.toLowerCase().endsWith('.json'))
  if (!jsonFile) throw new Error(`item de receita "${item.id}" não tem um arquivo .json de definição`)
  let raw: unknown
  try {
    raw = JSON.parse(jsonFile.content.toString('utf8'))
  } catch {
    throw new Error(`item de receita "${item.id}": JSON de definição inválido`)
  }
  const parsed = recipeInputSchema.safeParse(raw)
  if (!parsed.success) throw new Error(`item de receita "${item.id}": definição inválida — ${parsed.error.issues[0]?.message ?? 'formato inesperado'}`)
  return parsed.data
}

function installRecipeItem({ item, files, recipes }: InstallCatalogItemInput): InstallCatalogItemResult {
  if (!recipes) throw new Error(`instalação de receita "${item.id}" requer acesso ao RecipesStore do usuário`)
  const input = pickRecipeDefInput(item, files)
  const id = recipeMarketplaceId(item.id)
  const saved = recipes.save({ ...input, id })
  // "path" não é um caminho de arquivo aqui (não há fs por trás) — devolve o id efetivo no
  // RecipesStore, único dado útil pro chamador confirmar onde a receita foi parar.
  return { path: `recipe:${saved.id}` }
}

function uninstallRecipeItem(id: string, recipes: RecipesStoreLike | undefined): void {
  if (!recipes) return
  recipes.delete(recipeMarketplaceId(id))
}

function recipeInstalled(itemId: string, recipes: RecipesStoreLike | undefined): boolean {
  if (!recipes) return false
  return recipes.get(recipeMarketplaceId(itemId)) != null
}
