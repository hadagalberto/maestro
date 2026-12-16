import { writeFile } from 'node:fs/promises'
import { readBoundedFile } from './files/readBoundedFile'
import { parseDocument, stringify, type YAMLParseError } from 'yaml'
import { maestroConfigSchema } from '@shared/schemas'
import type { ConfigProblem, ProfileEntry } from '@shared/types'

export type LoadResult =
  | { ok: 'absent' }
  | { ok: true; profiles: Record<string, Required<Pick<ProfileEntry,'command'>> & ProfileEntry>; defaultProfile?: string }
  | { ok: false; problems: ConfigProblem[] }

export async function loadMaestroConfig(file: string): Promise<LoadResult> {
  let text: string
  try { text = (await readBoundedFile(file, 1024 * 1024)).toString('utf8') }
  catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return { ok: 'absent' }
    return { ok: false, problems: [{ kind: 'syntax', line: 1, col: 1, message: (e as Error).message }] }
  }

  const doc = parseDocument(text, { prettyErrors: true, uniqueKeys: true, strict: true })
  if (doc.errors.length) {
    return { ok: false, problems: doc.errors.map((e: YAMLParseError): ConfigProblem => ({
      kind: 'syntax', line: e.linePos?.[0]?.line ?? 0, col: e.linePos?.[0]?.col ?? 0, message: e.message,
    })) }
  }
  let data: unknown
  try { data = doc.toJS() }
  catch (e) { return { ok: false, problems: [{ kind: 'syntax', line: 1, col: 1, message: (e as Error).message }] } }
  if (data == null) return { ok: false, problems: [{ kind: 'syntax', line: 1, col: 1, message: 'maestro.yml está vazio' }] }

  const parsed = maestroConfigSchema.safeParse(data)
  if (!parsed.success) {
    return { ok: false, problems: parsed.error.issues.map((i): ConfigProblem => ({
      kind: 'schema', path: i.path.join('.') || '(root)', message: i.message,
    })) }
  }
  // F3 §4.5: agents: é alias de profiles: (v2) — o resto do app só vê profiles.
  const profiles = parsed.data.profiles ?? parsed.data.agents ?? {}
  return { ok: true, profiles, defaultProfile: parsed.data.defaultProfile }
}

export async function scaffoldMaestroConfig(file: string): Promise<void> {
  const starter = {
    version: 1,
    defaultProfile: 'claude',
    profiles: {
      claude: { command: 'claude', args: [] },
      codex: { command: 'codex', args: [] },
    },
  }
  // Starter continua v1 (simples). Header documenta a forma v2 com role.
  const header = [
    '# maestro.yml — perfis de CLI por projeto (config as code). Edite à mão.',
    '#',
    '# Formato v2 (agents: é alias de profiles:; role/model/effort/skills opcionais):',
    '# version: 2',
    '# defaultProfile: queen',
    '# agents:',
    '#   queen:',
    '#     command: claude',
    '#     role: orchestrator',
    '#     model: sonnet',
    '#     effort: medium',
    '#   worker:',
    '#     command: claude',
    '#     role: executor',
    '',
  ].join('\n')
  await writeFile(file, header + stringify(starter), 'utf8')
}
