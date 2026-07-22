// Flags de retomada de sessão por CLI. Puro; molde do yoloInject/harnessInject.
// No restore (boot) e no auto-restart, o pane volta continuando a conversa anterior
// em vez de abrir sessão nova — paridade com o --resume do Overclock.

const kind = (cmd: string): string =>
  (cmd.split(/[\\/]/).pop() ?? cmd).replace(/\.(exe|cmd|bat|ps1)$/i, '').toLowerCase()

/** Extrai o id de sessão do claude a partir do caminho do session file (basename sem .jsonl). */
export function resumeIdFromSessionFile(source: string | undefined, sessionFile: string | undefined): string | null {
  if (source !== 'claude' || !sessionFile) return null
  const base = sessionFile.split(/[\\/]/).pop() ?? ''
  const id = base.replace(/\.jsonl$/i, '')
  return id.length > 0 ? id : null
}

/**
 * Args de retomada para o spawn. Só claude por ora: `--resume <id>` (id = sessão
 * bindada pela telemetria). codex usa o subcomando `resume` (muda argv[0]) e o
 * mapeamento de id ainda não é confiável — fica como TODO, no-op até validado.
 */
export function resumeArgs(command: string, resumeId: string | undefined): string[] {
  if (!resumeId) return []
  switch (kind(command)) {
    case 'claude': return ['--resume', resumeId]
    // TODO codex: `codex resume <id>` é subcomando, não flag — exige reescrever argv[0].
    default: return []
  }
}
