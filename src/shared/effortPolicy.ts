// F8 (Harness automático) — pipeline determinístico complexidade → effort (design §5).
// Puro, mesma classe de agents.ts/harnessTable.ts. Não mexe na escala existente
// (minimal..xhigh, @shared/types) nem adiciona 'max' — ver §5.1 do design.

import type { EffortLevel } from './types'
import type { Complexity, TaskTag } from './taskTypes'

const EFFORT_ORDER: readonly EffortLevel[] = ['minimal', 'low', 'medium', 'high', 'xhigh']

/** §5.2 — mapa base complexidade → effort. */
export const EFFORT_BY_COMPLEXITY: Readonly<Record<Complexity, EffortLevel>> = {
  trivial: 'minimal',
  simples: 'low',
  media: 'medium',
  complexa: 'high',
  fronteira: 'xhigh',
}

function indexOf(effort: EffortLevel): number {
  return EFFORT_ORDER.indexOf(effort)
}

function clampIndex(i: number): number {
  return Math.max(0, Math.min(EFFORT_ORDER.length - 1, i))
}

function atIndex(i: number): EffortLevel {
  return EFFORT_ORDER[clampIndex(i)]
}

/**
 * Pipeline determinístico §5.3 (ordem fixa, não reordenar):
 * 1. base = EFFORT_BY_COMPLEXITY[complexity]
 * 2. 'risco:alto' → +1 nível, nunca abaixo de 'high'
 * 3. 'fanout'     → −1 nível
 * 4. clamp em [floor, ceil] (effortFloor/effortCeil da HarnessEntry do tipo)
 *
 * Clamp por capacidade de CLI (§5.4, `clampEffortFor`) é responsabilidade de quem injeta
 * a flag no spawn (renderer/cli/harness.ts) — não deste módulo, que é agnóstico de CLI.
 * PURO e determinístico: mesma entrada → mesma saída, sempre.
 */
export function effortFor(
  complexity: Complexity,
  tags: readonly TaskTag[],
  floor: EffortLevel,
  ceil: EffortLevel,
): EffortLevel {
  let level = indexOf(EFFORT_BY_COMPLEXITY[complexity])

  if (tags.includes('risco:alto')) level = Math.max(level + 1, indexOf('high'))
  if (tags.includes('fanout')) level -= 1

  const floorI = indexOf(floor)
  const ceilI = indexOf(ceil)
  // floor/ceil malformados (fora de ordem) nunca devem produzir um resultado fora da escala:
  // o teto real é max(floor, ceil) e o piso real é min(floor, ceil).
  const lo = Math.min(floorI, ceilI)
  const hi = Math.max(floorI, ceilI)

  return atIndex(Math.max(lo, Math.min(hi, level)))
}
