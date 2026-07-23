// core (marketplace unificado) — roteia instalação/desinstalação por CatalogItem.type.
// skill: delega para installer.ts (inalterado). agent: 1 arquivo .md no dir de agentes do
// CLI (mesmo staging→rename atômico + marker managed-by:maestro do installer). hook: merge
// no settings.json do CLI (hooks{event->[...]}), com backup (.maestro-bak) + marker por
// entrada (_maestroId) para permitir undo/uninstall sem apagar hooks pré-existentes do usuário.

import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync, copyFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { z } from 'zod'
import type { CatalogItem, CatalogItemType, SkillCli } from '@shared/skills'
import { catalogItemType } from '@shared/skills'
import { adapterFor } from '../skills/cliAdapters'
import { installSkill, uninstallSkill, safeRel, injectMarker } from '../skills/installer'
import { hasMaestroMarker } from '../skills/scanner'

export interface InstallCatalogItemInput {
  item: CatalogItem
  files: { rel: string; content: Buffer }[]
  cli: SkillCli
  home: string
}

export interface InstallCatalogItemResult { path: string }

export function installCatalogItem(input: InstallCatalogItemInput): InstallCatalogItemResult {
  const type = catalogItemType(input.item)
  switch (type) {
    case 'skill': return installSkillItem(input)
    case 'agent': return installAgentItem(input)
    case 'hook': return installHookItem(input)
    // F8 — schema aceita 'mcp' (§ CatalogItemType em shared/skills.ts) mas o instalador
    // (merge no config MCP do CLI, F-C do design doc) ainda não existe nesta fase.
    case 'mcp': throw new Error(`item "${input.item.id}": instalação de tipo "mcp" ainda não é suportada por este app`)
  }
}

export function uninstallCatalogItem(input: { type: CatalogItemType | undefined; id: string; cli: SkillCli; home: string }): void {
  const type = input.type ?? 'skill'
  switch (type) {
    case 'skill':
      // skill uninstall segue o fluxo existente (scanner resolve o path) — ver index.ts
      // skillsUninstall; esta rota só existe para completude de API, não é o caminho usado hoje.
      uninstallSkill(join(adapterFor(input.cli).installDir(input.home), input.id))
      return
    case 'agent':
      uninstallAgentItem(input.id, input.cli, input.home)
      return
    case 'hook':
      uninstallHookItem(input.id, input.home)
      return
    case 'mcp':
      // sem instalador (ver installCatalogItem) → nada a desinstalar.
      return
  }
}

// Presença "instalado" por tipo, por CLI — usado pelo catalog_search/Marketplace para o
// badge INSTALADO. skill NÃO é resolvido aqui (o SkillScanner já cobre, via index.ts);
// agent = arquivo <id>.md com marker do Maestro no agentsDir; hook = grupo com _maestroId
// no settings.json. mcp ainda não tem instalador (ver installCatalogItem acima) — nunca
// aparece como instalado. Só checa os CLIs declarados como compatíveis pelo item.
export function installedClisForCatalogItem(item: CatalogItem, home: string): SkillCli[] {
  const type = catalogItemType(item)
  if (type === 'skill' || type === 'mcp') return [] // skill: scanner (index.ts); mcp: sem instalador ainda
  const out: SkillCli[] = []
  for (const cli of item.clis) {
    if (type === 'agent') {
      const dir = adapterFor(cli).agentsDir(home)
      if (!dir) continue
      const dest = join(dir, `${item.id}.md`)
      if (!existsSync(dest)) continue
      try { if (hasMaestroMarker(readFileSync(dest, 'utf8'))) out.push(cli) } catch { /* ilegível → ausente */ }
    } else {
      // hook
      if (cli !== 'claude') continue
      const settingsPath = join(home, '.claude', 'settings.json')
      if (!existsSync(settingsPath)) continue
      if (hookInstalled(item.id, settingsPath)) out.push(cli)
    }
  }
  return out
}

/** true se algum grupo de hook no settings.json carrega o marker _maestroId === itemId. */
function hookInstalled(itemId: string, settingsPath: string): boolean {
  const settings = readSettingsObj(settingsPath)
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
  rmSync(join(dir, `${id}.md`), { force: true })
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
    return isObj(parsed) ? parsed : {}
  } catch {
    return {}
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
  ensureBackup(settingsPath)
  const settings = readSettingsObj(settingsPath)
  const hooks = isObj(settings.hooks) ? { ...(settings.hooks as Record<string, unknown>) } : {}
  const list = Array.isArray(hooks[def.event]) ? [...(hooks[def.event] as unknown[])] : []
  const group: Record<string, unknown> = { ...(def.matcher ? { matcher: def.matcher } : {}), hooks: def.hooks, [MAESTRO_HOOK_TAG]: itemId }
  const idx = list.findIndex((g) => isObj(g) && g[MAESTRO_HOOK_TAG] === itemId)
  if (idx >= 0) list[idx] = group
  else list.push(group)
  hooks[def.event] = list
  settings.hooks = hooks
  writeSettingsObj(settingsPath, settings)
}

/** Remove só a entrada marcada com itemId; se for a última entrada gerenciada pelo Maestro
 *  em todo o settings.json, restaura o backup (undo completo) em vez de reescrever. */
export function removeHookFromSettings(itemId: string, settingsPath: string): void {
  if (!existsSync(settingsPath)) return
  const settings = readSettingsObj(settingsPath)
  const hooks = isObj(settings.hooks) ? { ...(settings.hooks as Record<string, unknown>) } : {}
  for (const event of Object.keys(hooks)) {
    const list = Array.isArray(hooks[event]) ? (hooks[event] as unknown[]) : []
    const filtered = list.filter((g) => !(isObj(g) && g[MAESTRO_HOOK_TAG] === itemId))
    if (filtered.length > 0) hooks[event] = filtered
    else delete hooks[event]
  }
  let remaining = 0
  for (const event of Object.keys(hooks)) {
    for (const g of hooks[event] as unknown[]) {
      if (isObj(g) && MAESTRO_HOOK_TAG in g) remaining++
    }
  }
  if (remaining === 0) {
    restoreFromBackup(settingsPath)
    return
  }
  settings.hooks = hooks
  writeSettingsObj(settingsPath, settings)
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
