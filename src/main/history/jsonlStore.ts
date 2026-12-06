// HISTÓRICO §persistência — decisão registrada aqui (única fonte da verdade sobre o porquê).
//
// Restrição do encargo: proibido electron-rebuild / qualquer dep que exija build nativo
// (o app roda via prebuild N-API do node-pty; nunca mexer nessa toolchain — ver memória do
// projeto). Isso descarta better-sqlite3 de cara. As opções que sobram são (a) JSONL
// append-only + índice em memória, ou (b) sql.js (SQLite compilado p/ wasm, puro JS).
//
// Escolha: (a) JSONL. As consultas daqui (history:tokenUsage/history:activity) são filtros
// simples (missionId/agentName/model/categoria/nível) + agregações por chave — não há junção
// nem necessidade de índice em disco que justifique carregar um motor SQL inteiro (sql.js
// embute o binário wasm do SQLite todo — muito p/ um cap de 50k linhas de log). electron-store
// (já usado em handoffStore/recipesStore) foi descartado para ESTE volume porque ele reescreve
// o JSON completo a cada `.set()` — ótimo para caps pequenos (300/100 registros), caro demais
// quando o cap é 50k.
//
// Formato: 1 objeto JSON por linha, append via `appendFileSync` (nunca reescreve o arquivo
// no caminho comum). Parsing é TOLERANTE — uma linha corrompida (crash no meio de um write,
// versão antiga do schema) é silenciosamente pulada; histórico nunca pode derrubar o boot do
// app. Compactação: como append nunca reescreve, o arquivo cresceria sem limite entre boots —
// quando o nº de linhas gravadas desde a última compactação passa de `cap * COMPACT_FACTOR`,
// o arquivo é reescrito (tmp+rename, atômico) só com as `cap` linhas mais recentes (mesmo
// conjunto já mantido em memória). Isso amortiza o custo de I/O em vez de compactar a cada linha.
import { appendFileSync, mkdirSync, readFileSync, writeFileSync, renameSync } from 'node:fs'
import { dirname } from 'node:path'

const COMPACT_FACTOR = 1.5

export class JsonlStore<T> {
  private rows: T[]
  private appendedSinceCompact = 0
  private needsSeparator = false

  constructor(private file: string, private cap: number, private accepts: (row: unknown) => boolean = (row) => row != null) {
    this.rows = this.readAll()
  }

  private readAll(): T[] {
    let raw: string
    try { raw = readFileSync(this.file, 'utf8') } catch { return [] }
    this.needsSeparator = raw.length > 0 && !raw.endsWith('\n')
    const out: T[] = []
    for (const line of raw.split('\n')) {
      const trimmed = line.trim()
      if (!trimmed) continue
      try {
        const row: unknown = JSON.parse(trimmed)
        if (this.accepts(row)) out.push(row as T)
      } catch { /* linha corrompida — tolerante, pula */ }
    }
    return out.slice(-this.cap)
  }

  append(row: T): void {
    this.rows.push(row)
    if (this.rows.length > this.cap) this.rows = this.rows.slice(-this.cap)
    try {
      mkdirSync(dirname(this.file), { recursive: true })
      appendFileSync(this.file, `${this.needsSeparator ? '\n' : ''}${JSON.stringify(row)}\n`, 'utf8')
      this.needsSeparator = false
      this.appendedSinceCompact += 1
      if (this.appendedSinceCompact > this.cap * COMPACT_FACTOR) this.compact()
    } catch (e) {
      // An interrupted write may have left a partial line.
      this.needsSeparator = true
      console.error('[history] append', e)
    }
  }

  private compact(): void {
    try {
      const tmp = `${this.file}.tmp`
      const body = this.rows.map((r) => JSON.stringify(r)).join('\n')
      writeFileSync(tmp, this.rows.length ? `${body}\n` : '', 'utf8')
      renameSync(tmp, this.file)
      this.appendedSinceCompact = 0
    } catch (e) { console.error('[history] compact', e) }
  }

  all(): readonly T[] { return this.rows }
}
