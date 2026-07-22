// F5 §4.5 — scanner de skills instaladas: varre os adapters data-driven (cliAdapters.ts),
// parseia o frontmatter YAML de cada SKILL.md e dedupe por id (case-fold no win32).
// Stateless: re-lê o FS a cada chamada (nenhuma cache — concorrência com install/uninstall
// é resolvida pelo rename atômico do installer, nunca pelo scanner).

import { readdirSync, readFileSync, existsSync, statSync } from 'node:fs'
import { join, basename } from 'node:path'
import { parse as parseYaml } from 'yaml'
import type { SkillInfo, SkillPresence, SkillScope } from '@shared/skills'
import { allAdapters, type SkillDirCtx } from './cliAdapters'

export interface ScanDeps { home: string; projectRoot: () => string | null }

const MARKER = '<!-- managed-by: maestro -->'
const PLUGIN_MAX_DEPTH = 6

export function hasMaestroMarker(raw: string): boolean {
  return raw.includes(MARKER)
}

/** Extrai o frontmatter YAML entre os dois primeiros '---'. null = ausente/inválido. */
export function parseSkillMd(raw: string): { name?: string; description?: string; version?: string } | null {
  if (!raw.startsWith('---')) return null
  const end = raw.indexOf('\n---', 3)
  if (end === -1) return null
  const fm = raw.slice(3, end)
  try {
    const data: unknown = parseYaml(fm)
    if (!data || typeof data !== 'object' || Array.isArray(data)) return null
    const d = data as Record<string, unknown>
    return {
      name: typeof d.name === 'string' ? d.name : undefined,
      description: typeof d.description === 'string' ? d.description : undefined,
      version: typeof d.version === 'string' ? d.version : undefined,
    }
  } catch {
    return null
  }
}

const isDir = (p: string): boolean => { try { return statSync(p).isDirectory() } catch { return false } }
const readDirSafe = (p: string): string[] => { try { return readdirSync(p) } catch { return [] } }

// Defensivo (apêndice F5): layout de ~/.claude/plugins muda entre versões do claude — nunca
// assertar estrutura exata. Glob por SKILL.md, depth <= 6, ignora node_modules.
function findPluginSkillMds(root: string, depth: number, acc: { dir: string; file: string }[]): void {
  if (depth > PLUGIN_MAX_DEPTH || !isDir(root)) return
  for (const entry of readDirSafe(root)) {
    if (entry === 'node_modules') continue
    const abs = join(root, entry)
    if (!isDir(abs)) continue
    const skillMd = join(abs, 'SKILL.md')
    if (existsSync(skillMd)) acc.push({ dir: abs, file: skillMd })
    findPluginSkillMds(abs, depth + 1, acc)
  }
}

interface Found { id: string; scope: SkillScope; path: string; raw: string }

function readSkillMd(dir: string, id: string, scope: SkillScope): Found | null {
  const skillMd = join(dir, 'SKILL.md')
  if (!existsSync(skillMd)) return null
  try {
    return { id, scope, path: skillMd, raw: readFileSync(skillMd, 'utf8') }
  } catch {
    return null // EPERM etc. — best-effort, pula (apêndice: diretório ilegível é pulado silenciosamente)
  }
}

function scanFlat(dir: string, scope: SkillScope): Found[] {
  if (!isDir(dir)) return []
  const out: Found[] = []
  for (const entry of readDirSafe(dir)) {
    const abs = join(dir, entry)
    if (!isDir(abs)) continue
    const f = readSkillMd(abs, entry, scope)
    if (f) out.push(f)
  }
  return out
}

function scanRecursive(dir: string, scope: SkillScope): Found[] {
  if (!isDir(dir)) return []
  const hits: { dir: string; file: string }[] = []
  findPluginSkillMds(dir, 0, hits)
  const out: Found[] = []
  for (const h of hits) {
    const f = readSkillMd(h.dir, basename(h.dir), scope)
    if (f) out.push(f)
  }
  return out
}

// Windows: filesystem case-insensitive — dedupe por id case-fold só no win32 (spec §7).
const foldKey = (id: string): string => (process.platform === 'win32' ? id.toLowerCase() : id)

export class SkillScanner {
  constructor(private deps: ScanDeps) {}

  scan(): SkillInfo[] {
    const ctx: SkillDirCtx = { home: this.deps.home, projectRoot: this.deps.projectRoot() }
    const byKey = new Map<string, SkillInfo>()

    for (const adapter of allAdapters()) {
      for (const spec of adapter.dirs) {
        const dir = spec.dir(ctx)
        if (!dir) continue
        const found = spec.recursive ? scanRecursive(dir, spec.scope) : scanFlat(dir, spec.scope)
        for (const f of found) {
          const parsed = parseSkillMd(f.raw)
          const presence: SkillPresence = {
            cli: adapter.cli,
            scope: f.scope,
            path: f.path,
            managedByMaestro: hasMaestroMarker(f.raw),
          }
          const key = foldKey(f.id)
          const existing = byKey.get(key)
          if (existing) {
            existing.presences.push(presence)
            continue
          }
          byKey.set(key, {
            id: f.id,
            name: parsed?.name ?? f.id,
            description: parsed?.description ?? '',
            version: parsed?.version,
            presences: [presence],
            warnings: parsed === null ? ['frontmatter inválido'] : undefined,
          })
        }
      }
    }
    return [...byKey.values()]
  }
}
