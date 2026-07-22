// Colunas/linhas automáticas do grid dinâmico. Puro e testável.
// cols = min(4, ceil(sqrt(n))); rows = ceil(n/cols). Teto de 4 colunas
// (paridade prática com Overclock; 4 dá densidade em ultrawide sem virar
// miniatura). n<=0 → grid vazio {0,0}.
export function gridDims(n: number): { cols: number; rows: number } {
  if (n <= 0) return { cols: 0, rows: 0 }
  const cols = Math.min(4, Math.ceil(Math.sqrt(n)))
  const rows = Math.ceil(n / cols)
  return { cols, rows }
}
