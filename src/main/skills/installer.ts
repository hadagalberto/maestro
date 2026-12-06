// F5 §4.6 — instalação 1-clique: safeRel (defesa de path traversal) + staging→rename
// atômico (mesmo volume: staging fica DENTRO do targetDir, apêndice Windows) + marker
// '<!-- managed-by: maestro -->' injetado no SKILL.md instalado.

import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { hasMaestroMarker } from './scanner'

export const MARKER = '<!-- managed-by: maestro -->'

/**
 * null se o caminho relativo for perigoso: começa com '/' ou '\', contém segmento '..',
 * drive letter (C:), UNC (\\ ou //), byte nulo, ou segmento vazio (barra dupla).
 */
export function safeRel(rel: string): string | null {
  if (!rel || rel.includes('\0')) return null
  if (rel.startsWith('/') || rel.startsWith('\\')) return null
  if (/^[a-zA-Z]:/.test(rel)) return null
  const segments = rel.split(/[\\/]/)
  if (segments.some((s) => !s || s === '..' || s.includes(':') ||
    (s !== '.' && /[. ]$/.test(s)) || /^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i.test(s))) return null
  return rel
}

/** Injeta o marker managed-by no conteúdo (idempotente — não duplica se já presente).
 *  Exportado para reuso por installByType.ts (agent.md usa o mesmo marker do SKILL.md). */
export function injectMarker(content: Buffer): Buffer {
  const text = content.toString('utf8')
  if (hasMaestroMarker(text)) return content
  const sep = text.endsWith('\n') ? '' : '\n'
  return Buffer.from(`${text}${sep}${MARKER}\n`, 'utf8')
}

export interface InstallInput {
  id: string
  files: { rel: string; content: Buffer }[]
  targetDir: string
}

export function installSkill(input: InstallInput): { path: string } {
  const { id, files, targetDir } = input
  if (!/^[a-z0-9][a-z0-9-]*$/i.test(id) || safeRel(id) == null) throw new Error('id de skill inválido')
  const dest = join(targetDir, id)

  if (existsSync(dest)) {
    let existingRaw = ''
    try { existingRaw = readFileSync(join(dest, 'SKILL.md'), 'utf8') } catch { /* sem SKILL.md existente */ }
    if (!hasMaestroMarker(existingRaw)) {
      throw new Error('skill não gerenciada pelo Maestro — remova manualmente para substituir')
    }
  }

  const staging = join(targetDir, `.maestro-staging-${id}`)
  rmSync(staging, { recursive: true, force: true })
  mkdirSync(staging, { recursive: true })
  try {
    for (const f of files) {
      const rel = safeRel(f.rel)
      if (rel == null) throw new Error(`caminho de arquivo inválido: ${f.rel}`)
      const abs = join(staging, rel)
      mkdirSync(dirname(abs), { recursive: true })
      const content = rel.toLowerCase() === 'skill.md' ? injectMarker(f.content) : f.content
      writeFileSync(abs, content)
    }
  } catch (e) {
    rmSync(staging, { recursive: true, force: true })
    throw e
  }

  rmSync(dest, { recursive: true, force: true })
  renameSync(staging, dest)
  return { path: dest }
}

export function uninstallSkill(dir: string): void {
  rmSync(dir, { recursive: true, force: true })
}
