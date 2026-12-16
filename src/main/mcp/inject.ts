import { chmodSync, writeFileSync, readFileSync, mkdirSync, statSync, lstatSync } from 'node:fs'
import { join, dirname } from 'node:path'
import type { QueenAuth } from '../queen/auth'

// Auto-conecta cada CLI aberto ao servidor MCP da Queen, com a estratégia que cada um
// suporta de forma não-interativa (verificado nas docs oficiais):
//   claude     → flag --mcp-config <arquivo> (arquivo estático com ${VAR})
//   codex      → flags -c mcp_servers.maestro.* (url + bearer_token_env_var)
//   opencode   → env OPENCODE_CONFIG_CONTENT (JSON inline, {env:VAR})
//   gemini     → arquivo .gemini/settings.json (httpUrl + headers, ${VAR})
//   amp        → arquivo .amp/settings.json (amp.mcpServers, ${VAR})
//   antigravity→ arquivo .agents/mcp_config.json (serverUrl + token literal; sem ${VAR})
// O token nunca vai no argv: vem do env do painel (MAESTRO_MCP_TOKEN), exceto no
// antigravity, que não expande env e por isso recebe o token escrito no arquivo (gitignored).

export interface QueenLive { url: string; token: string }
export interface SpawnAug { args: string[]; env: Record<string, string> }

const NAME = 'maestro'
const URL_ENV = 'MAESTRO_MCP_URL'
const TOKEN_ENV = 'MAESTRO_MCP_TOKEN'

export function augmentPaneMcp(command: string, cwd: string, url: string | undefined, auth: QueenAuth, configPath: string | null, id: string): SpawnAug {
  if (!url) return { args: [], env: {} }
  const token = auth.issuePaneToken(id)
  const aug = applyMcp(command, cwd, { url, token }, configPath)
  return { args: aug.args, env: { ...aug.env, [URL_ENV]: url, [TOKEN_ENV]: token } }
}

export function cliKind(command: string): string {
  return (command.split(/[\\/]/).pop() ?? command).replace(/\.(exe|cmd|bat|ps1)$/i, '').toLowerCase()
}

// --- flag/env (puro) ---
// A identidade vem da credencial individual do pane no env (MAESTRO_MCP_TOKEN),
// não mais de `?tid=` na URL. codex/opencode usam a URL crua; o bearer via env herda o token
// por-pane. terminalId é mantido na assinatura só por compat de call site (não afeta a URL).
export function flagEnvFor(command: string, queen: QueenLive, claudeConfigPath: string | null, _terminalId?: string): SpawnAug {
  const url = queen.url
  switch (cliKind(command)) {
    case 'claude':
      return claudeConfigPath ? { args: ['--mcp-config', claudeConfigPath], env: {} } : { args: [], env: {} }
    case 'codex':
      return { args: ['-c', `mcp_servers.${NAME}.url="${url}"`, '-c', `mcp_servers.${NAME}.bearer_token_env_var="${TOKEN_ENV}"`], env: {} }
    case 'opencode':
      return { args: [], env: { OPENCODE_CONFIG_CONTENT: JSON.stringify({ mcp: { [NAME]: { type: 'remote', url, enabled: true, headers: { Authorization: `Bearer {env:${TOKEN_ENV}}` } } } }) } }
    default:
      return { args: [], env: {} }
  }
}

// --- merges de arquivo (puros): null = não mexer (conteúdo existente inválido) ---
function parseObj(s: string | null): Record<string, unknown> | null {
  if (s == null || s.trim() === '') return {}
  try { const v: unknown = JSON.parse(s); return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null }
  catch { return null }
}
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {})

export function mergeGemini(existing: string | null): string | null {
  const cfg = parseObj(existing); if (!cfg) return null
  cfg.mcpServers = { ...obj(cfg.mcpServers), [NAME]: { httpUrl: `\${${URL_ENV}}`, headers: { Authorization: `Bearer \${${TOKEN_ENV}}` } } }
  return JSON.stringify(cfg, null, 2)
}
export function mergeAmp(existing: string | null): string | null {
  const cfg = parseObj(existing); if (!cfg) return null
  cfg['amp.mcpServers'] = { ...obj(cfg['amp.mcpServers']), [NAME]: { url: `\${${URL_ENV}}`, headers: { Authorization: `Bearer \${${TOKEN_ENV}}` } } }
  return JSON.stringify(cfg, null, 2)
}
// Antigravity grava a credencial do pane porque o CLI não expande env aqui.
// Limitação (apêndice): o arquivo é por-cwd; dois panes antigravity no mesmo cwd sobrescrevem-se.
export function mergeAntigravity(existing: string | null, queen: QueenLive): string | null {
  const cfg = parseObj(existing); if (!cfg) return null
  cfg.mcpServers = { ...obj(cfg.mcpServers), [NAME]: { serverUrl: queen.url, headers: { Authorization: `Bearer ${queen.token}` } } }
  return JSON.stringify(cfg, null, 2)
}

interface FileTarget { rel: string; ignore: string; merge: (existing: string | null) => string | null }
export function fileTargetsFor(command: string, queen: QueenLive): FileTarget[] {
  switch (cliKind(command)) {
    case 'gemini': return [{ rel: '.gemini/settings.json', ignore: '.gemini/', merge: mergeGemini }]
    case 'amp': return [{ rel: '.amp/settings.json', ignore: '.amp/', merge: mergeAmp }]
    case 'antigravity': case 'agy': return [{ rel: '.agents/mcp_config.json', ignore: '.agents/', merge: (e) => mergeAntigravity(e, queen) }]
    default: return []
  }
}

const isDir = (p: string): boolean => { try { return statSync(p).isDirectory() } catch { return false } }

function statIfPresent(path: string) {
  try { return lstatSync(path) }
  catch (e) { if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null; throw e }
}

function regularFileText(file: string): string | null {
  const stat = statIfPresent(file)
  if (stat && (!stat.isFile() || stat.size > 1024 * 1024)) throw new Error('arquivo de configuração inválido')
  return stat ? readFileSync(file, 'utf8') : null
}

function ensureGitignore(cwd: string, line: string): void {
  const gi = join(cwd, '.gitignore')
  const cur = regularFileText(gi) ?? ''
  // Git's last matching rule wins (see gitignore(5)). Append after any negation.
  if (cur.trimEnd().split(/\r?\n/).at(-1) === line) return
  writeFileSync(gi, cur + (cur && !cur.endsWith('\n') ? '\n' : '') + line + '\n')
}

// Aplica a injeção: devolve args/env p/ o spawn e escreve os arquivos de config necessários.
export function applyMcp(command: string, cwd: string, queen: QueenLive | null, claudeConfigPath: string | null, terminalId?: string): SpawnAug {
  if (!queen) return { args: [], env: {} }
  const aug = flagEnvFor(command, queen, claudeConfigPath, terminalId)
  const targets = fileTargetsFor(command, queen)
  if (targets.length && isDir(cwd)) {
    for (const t of targets) {
      try {
        const abs = join(cwd, t.rel)
        const parent = dirname(abs)
        const parentStat = statIfPresent(parent)
        if (parentStat && !parentStat.isDirectory()) continue
        const existing = regularFileText(abs)
        const next = t.merge(existing)
        if (next == null) continue // não corromper config existente inválido
        ensureGitignore(cwd, t.ignore)
        mkdirSync(parent, { recursive: true })
        if (t.ignore === '.agents/') {
          if (existing !== null) chmodSync(abs, 0o600)
          writeFileSync(abs, next, { mode: 0o600 })
        } else writeFileSync(abs, next)
      } catch { /* best-effort por CLI */ }
    }
  }
  return aug
}
