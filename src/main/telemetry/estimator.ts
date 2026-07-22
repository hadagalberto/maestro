// F7 §4.9 — fallback bytes→tokens (~4 bytes/token, superestima por incluir ANSI; aceitável
// pois o número é explicitamente marcado com `~`). Input não é estimável por fora.
export function estimateTokensOut(bytes: number): number {
  return Math.ceil(bytes / 4)
}
