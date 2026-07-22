// F7 §4.3 — slug de projeto do Claude Code + roots (com overrides p/ testes/e2e).
import { resolve, join } from 'node:path'
import { homedir } from 'node:os'

// Regra verificada contra diretórios reais (ver spec §3): todo caractere não-alfanumérico
// vira '-' (drive letter, ':', '\\', '_', '.' inclusive).
export function claudeProjectSlug(cwd: string): string {
  return resolve(cwd).replace(/[^a-zA-Z0-9]/g, '-')
}

export function claudeProjectsDir(env: NodeJS.ProcessEnv = process.env): string {
  if (env['MAESTRO_TELEMETRY_CLAUDE_ROOT']) return env['MAESTRO_TELEMETRY_CLAUDE_ROOT']
  const base = env['CLAUDE_CONFIG_DIR'] ?? join(homedir(), '.claude')
  return join(base, 'projects')
}

export function codexSessionsDir(env: NodeJS.ProcessEnv = process.env): string {
  if (env['MAESTRO_TELEMETRY_CODEX_ROOT']) return env['MAESTRO_TELEMETRY_CODEX_ROOT']
  const base = env['CODEX_HOME'] ?? join(homedir(), '.codex')
  return join(base, 'sessions')
}
