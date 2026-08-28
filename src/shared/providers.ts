// F9 — tela Providers (molde do Overclock: CLIs detectados no PATH + providers remotos por
// API key). Dois universos:
//   1) CLI local: claude/codex/gemini/antigravity/opencode/amp — presença via `which` +
//      lista ESTÁTICA de modelos conhecidos (não consulta o CLI instalado, ver CLI_MODELS).
//   2) Remoto/API: metadados (nome/baseUrl/models) persistidos em settings.remoteProviders;
//      a API key NUNCA acompanha os metadados — vive cifrada via safeStorage (KeyStore,
//      main-only) e só um flag `hasKey` cruza para o renderer.

export type CliId = 'claude' | 'codex' | 'gemini' | 'antigravity' | 'opencode' | 'amp'

export const KNOWN_CLIS: readonly CliId[] = ['claude', 'codex', 'gemini', 'antigravity', 'opencode', 'amp']

// Binário de cada CLI. Casa com `kind(command)` de renderer/cli/harness.ts (basename sem
// extensão, minúsculo) — antigravity é o único cujo comando não é o próprio id (`agy`).
// Usado quando a tabela de harness força um CLI para um tipo de tarefa (HarnessEntry.cli):
// o profile do agente é preservado (role/env/cwd), só o comando é trocado.
export const CLI_COMMAND: Readonly<Record<CliId, string>> = {
  claude: 'claude',
  codex: 'codex',
  gemini: 'gemini',
  antigravity: 'agy',
  opencode: 'opencode',
  amp: 'amp',
}

// Lista estática documentada por CLI — popula o picker de model sem depender de rede/CLI
// instalado. Fonte: nomes de modelo divulgados por cada CLI (claude: apelidos oficiais;
// codex: família gpt-5.1*; gemini: família 2.5; antigravity/opencode: multi-model, lista
// best-effort dos mais citados; amp: modelo único "default", sem seleção pública de model).
export const CLI_MODELS: Readonly<Record<CliId, readonly string[]>> = {
  claude: ['sonnet', 'opus', 'haiku', 'fable'],
  codex: ['gpt-5.1-codex', 'gpt-5.1-codex-mini', 'gpt-5.1'],
  gemini: ['gemini-2.5-pro', 'gemini-2.5-flash'],
  antigravity: ['gemini-3-pro', 'claude-sonnet-4.5', 'gpt-5.1'],
  opencode: ['claude-sonnet-4.5', 'gpt-5.1', 'gemini-2.5-pro'],
  amp: ['default'],
}

export interface CliDetection {
  cli: CliId
  present: boolean
  models?: string[]   // ausente quando !present
}

// Metadados persistidos (settings.remoteProviders) — SEM key.
export interface RemoteProviderConfig {
  id: string
  name: string
  baseUrl: string
  models: string[]
}

// Shape devolvido ao renderer: metadados + flag (a key nunca volta pro renderer).
export interface RemoteProviderView extends RemoteProviderConfig {
  hasKey: boolean
}

export interface RemoteProviderInput {
  name: string
  baseUrl: string
  models: string[]
}
