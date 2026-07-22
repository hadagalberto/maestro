// F7 §4.2 — detecção do CLI a partir do comando spawnado. Mesma heurística de basename
// sem extensão usada em src/renderer/cli/yolo.ts e src/main/mcp/inject.ts (padrão
// documentado em maestro/terminais-perfis.md §11.8 — este é o 4º ponto do padrão).
export type CliKind = 'claude' | 'codex' | 'other'

export function cliKindOf(command: string): CliKind {
  const base = (command.split(/[\\/]/).pop() ?? command).replace(/\.(exe|cmd|bat|ps1)$/i, '').toLowerCase()
  if (base === 'claude') return 'claude'
  if (base === 'codex') return 'codex'
  return 'other'
}
