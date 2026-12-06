// F7 §4.10 — orquestra tudo: descoberta de candidatos, binding, leitura incremental,
// parsing, precificação e emissão pro renderer. Telemetria nunca é motivo de erro
// visível (§6) — poll() inteiro é tolerante por pane.
import { readdirSync, statSync, constants, openSync, closeSync, fstatSync, readSync } from 'node:fs'
import { join } from 'node:path'
import type { TelemetrySnapshot, PaneTelemetry } from '@shared/telemetry'
import { cliKindOf, type CliKind } from './cliKind'
import { claudeProjectSlug, claudeProjectsDir, codexSessionsDir } from './slug'
import { TailReader } from './tailReader'
import { parseClaudeLine, ClaudeAccumulator } from './parsers/claudeParser'
import { parseCodexLine } from './parsers/codexParser'
import { costUsd as computeCostUsd } from './pricing'
import { estimateTokensOut } from './estimator'
import { updateMatcher, EMPTY_MATCHER_STATE, type Candidate, type MatcherState } from './sessionMatcher'
import { canonical } from '../trust'

const DISCOVERY_MS = 10 * 60 * 1000   // §Critério 9 — descoberta encerra após 10min sem match
const GRACE_MS = 30_000               // grace antes do fallback estimator (claude/codex)
const REBIND_STALE_MS = 60_000        // arquivo vinculado sem crescer → tenta rebind/unbind
const BAD_LINES_LIMIT = 50
const DIR_CACHE_MS = 5_000
const MAX_SESSION_HEADER_BYTES = 64 * 1024

interface CodexFileTotals { in_: number; cachedIn: number; cacheWrite: number; out: number }

interface BoundFileMeta {
  lastSize: number
  lastGrowthAt: number
  missingSince: number | null
}

interface PaneState {
  id: string
  cliKind: CliKind
  cwd: string
  spawnedAt: number
  lastOutputAt: number | null
  outputBytes: number
  matcher: MatcherState
  claimedFiles: string[]
  readers: Map<string, TailReader>
  fileMeta: Map<string, BoundFileMeta>
  claudeAccum: ClaudeAccumulator
  codexTotals: Map<string, CodexFileTotals>
  lastModel: string | undefined
  discovering: boolean
  discoveryOpenedAt: number
  badLines: Map<string, number>
  blacklisted: Set<string>
  warned: Set<string>
  closed: boolean
  frozen?: PaneTelemetry // snapshot congelado no momento do paneClosed (§4.14)
}

export interface TelemetryDeps {
  enabled: () => boolean
  emit: (snap: TelemetrySnapshot) => void
  env?: NodeJS.ProcessEnv
  now?: () => number
  pollMs?: number
}

function shallowEqualSnapshot(a: TelemetrySnapshot, b: TelemetrySnapshot): boolean {
  const ak = Object.keys(a)
  const bk = Object.keys(b)
  if (ak.length !== bk.length) return false
  for (const k of ak) {
    const av = a[k]; const bv = b[k]
    if (!bv) return false
    if (av.tokensIn !== bv.tokensIn || av.tokensOut !== bv.tokensOut || av.cacheRead !== bv.cacheRead ||
        av.cacheWrite !== bv.cacheWrite || av.costUsd !== bv.costUsd || av.costIncomplete !== bv.costIncomplete ||
        av.source !== bv.source || av.model !== bv.model || av.sessionFile !== bv.sessionFile) return false
  }
  return true
}

export class TelemetryService {
  private panes = new Map<string, PaneState>()
  private claimedGlobal = new Set<string>()
  private dirCache = new Map<string, { at: number; files: string[] }>()
  private timer: ReturnType<typeof setInterval> | null = null
  private lastEmitted: TelemetrySnapshot = {}
  private wasEnabled = true
  private readonly env: NodeJS.ProcessEnv
  private readonly now: () => number
  private readonly pollMs: number

  constructor(private deps: TelemetryDeps) {
    this.env = deps.env ?? process.env
    this.now = deps.now ?? (() => Date.now())
    this.pollMs = deps.pollMs ?? 2000
  }

  // idempotente por id: reabre a janela de descoberta preservando o que já foi
  // acumulado nesta instância (se o pane já existia — ex.: auto-restart do PTY).
  paneOpened(p: { id: string; command: string; cwd: string }): void {
    const existing = this.panes.get(p.id)
    const now = this.now()
    if (existing) {
      existing.closed = false
      existing.cwd = p.cwd
      existing.cliKind = cliKindOf(p.command)
      // re-registra os claims no mapa global: se algum arquivo foi reivindicado por outro
      // pane enquanto este estava fechado, não há como continuar lendo com segurança — o
      // total já acumulado (claudeAccum/codexTotals) é preservado, só o binding é descartado.
      const kept: string[] = []
      for (const f of existing.claimedFiles) {
        if (this.claimedGlobal.has(f)) {
          existing.readers.delete(f)
          existing.fileMeta.delete(f)
          existing.badLines.delete(f)
          continue
        }
        this.claimedGlobal.add(f)
        kept.push(f)
      }
      existing.claimedFiles = kept
      existing.frozen = undefined
      if (existing.claimedFiles.length === 0) { existing.discovering = true; existing.discoveryOpenedAt = now }
      return
    }
    this.panes.set(p.id, {
      id: p.id,
      cliKind: cliKindOf(p.command),
      cwd: p.cwd,
      spawnedAt: now,
      lastOutputAt: null,
      outputBytes: 0,
      matcher: EMPTY_MATCHER_STATE,
      claimedFiles: [],
      readers: new Map(),
      fileMeta: new Map(),
      claudeAccum: new ClaudeAccumulator(),
      codexTotals: new Map(),
      lastModel: undefined,
      discovering: true,
      discoveryOpenedAt: now,
      badLines: new Map(),
      blacklisted: new Set(),
      warned: new Set(),
      closed: false,
    })
  }

  // Tap barato do PtyHostBridge: só soma bytes + timestamp.
  paneOutput(id: string, bytes: number): void {
    const p = this.panes.get(id)
    if (!p) return
    p.outputBytes += bytes
    p.lastOutputAt = this.now()
  }

  // Pane morreu (onExit) mas ainda pode reaparecer via paneOpened (auto-restart) — §4.14
  // manda congelar o valor até o pane ser removido do grid, não fazê-lo desaparecer.
  // Libera os claims globais (outro pane pode bindar o arquivo nesse intervalo) mas mantém
  // claimedFiles/readers/totais no PaneState para o caso comum de reabertura do MESMO pane.
  paneClosed(id: string): void {
    const p = this.panes.get(id)
    if (!p) return
    for (const f of p.claimedFiles) this.claimedGlobal.delete(f)
    p.closed = true
    p.discovering = false
    p.frozen = this.telemetryFor(p, this.now())
  }

  // Usuário tirou o pane do grid (pty:kill sem keepScrollback) — aí sim libera tudo e some
  // do snapshot. Desvio pequeno da §4.12: um método por evento semanticamente distinto
  // (exit do processo vs. remoção do pane pelo usuário) em vez de sobrecarregar um só.
  paneRemoved(id: string): void {
    const p = this.panes.get(id)
    if (!p) return
    for (const f of p.claimedFiles) this.claimedGlobal.delete(f)
    this.panes.delete(id)
  }

  snapshot(): TelemetrySnapshot { return this.deps.enabled() ? this.buildSnapshot() : {} }

  start(): void {
    if (this.timer) return
    this.timer = setInterval(() => this.poll(), this.pollMs)
  }
  stop(): void {
    if (this.timer) { clearInterval(this.timer); this.timer = null }
  }

  poll(): void {
    const now = this.now()
    if (!this.deps.enabled()) {
      if (this.wasEnabled) { this.deps.emit({}); this.lastEmitted = {} }
      this.wasEnabled = false
      return
    }
    const reactivated = !this.wasEnabled
    this.wasEnabled = true
    for (const pane of this.panes.values()) {
      try { this.pollPane(pane, now) } catch { /* telemetria nunca quebra o app */ }
    }
    const snap = this.buildSnapshot()
    if (reactivated || !shallowEqualSnapshot(snap, this.lastEmitted)) {
      this.deps.emit(snap)
      this.lastEmitted = snap
    }
  }

  // --- internals ---------------------------------------------------------

  private listDir(dir: string, now: number): string[] {
    const c = this.dirCache.get(dir)
    if (c && now - c.at < DIR_CACHE_MS) return c.files
    let files: string[] = []
    try { files = readdirSync(dir) } catch { files = [] }
    this.dirCache.set(dir, { at: now, files })
    return files
  }

  private claudeCandidates(pane: PaneState, now: number): Candidate[] {
    const dir = join(claudeProjectsDir(this.env), claudeProjectSlug(pane.cwd))
    const names = this.listDir(dir, now).filter((n) => n.endsWith('.jsonl'))
    const out: Candidate[] = []
    for (const n of names) {
      const file = join(dir, n)
      if (pane.blacklisted.has(file)) continue
      try {
        const st = statSync(file)
        if (!st.isFile() || st.mtimeMs < pane.spawnedAt - 2000) continue
        out.push({ file, mtimeMs: st.mtimeMs, sizeBytes: st.size })
      } catch { /* arquivo pode ter sumido entre readdir e stat — ignora */ }
    }
    return out
  }

  private readFirstLineCwd(file: string): string | null {
    let fd: number | undefined
    try {
      fd = openSync(file, constants.O_RDONLY | (constants.O_NONBLOCK ?? 0))
      if (!fstatSync(fd).isFile()) return null
      const header = Buffer.allocUnsafe(MAX_SESSION_HEADER_BYTES)
      let length = 0
      while (length < header.length) {
        const size = readSync(fd, header, length, header.length - length, length)
        if (!size) break
        const newline = header.subarray(length, length + size).indexOf(10)
        if (newline !== -1) { length += newline; break }
        length += size
      }
      if (length === header.length) return null
      const parsed = parseCodexLine(header.toString('utf8', 0, length))
      return parsed?.kind === 'meta' ? parsed.cwd : null
    } catch { return null }
    finally { if (fd !== undefined) closeSync(fd) }
  }

  private codexCandidates(pane: PaneState, now: number): Candidate[] {
    const root = codexSessionsDir(this.env)
    const wantCwd = canonical(pane.cwd)
    const out: Candidate[] = []
    for (const day of this.codexDayDirs(root, now)) {
      const names = this.listDir(day, now).filter((n) => n.endsWith('.jsonl'))
      for (const n of names) {
        const file = join(day, n)
        if (pane.blacklisted.has(file)) continue
        try {
          const st = statSync(file)
          if (!st.isFile() || st.mtimeMs < pane.spawnedAt - 2000) continue
          const cwd = this.readFirstLineCwd(file)
          if (cwd == null || canonical(cwd) !== wantCwd) continue
          out.push({ file, mtimeMs: st.mtimeMs, sizeBytes: st.size })
        } catch { /* ignora */ }
      }
    }
    return out
  }

  private codexDayDirs(root: string, now: number): string[] {
    const dirs: string[] = []
    const yesterday = new Date(now)
    yesterday.setDate(yesterday.getDate() - 1)
    for (const d of [new Date(now), yesterday]) {
      const y = String(d.getFullYear())
      const m = String(d.getMonth() + 1).padStart(2, '0')
      const day = String(d.getDate()).padStart(2, '0')
      dirs.push(join(root, y, m, day))
    }
    return dirs
  }

  private bindFile(pane: PaneState, file: string, now: number): void {
    pane.readers.set(file, new TailReader(file, 0))
    pane.claimedFiles.push(file)
    pane.fileMeta.set(file, { lastSize: 0, lastGrowthAt: now, missingSince: null })
    this.claimedGlobal.add(file)
    pane.discovering = false
    pane.badLines.set(file, 0)
  }

  private unbindFile(pane: PaneState, file: string, warn: boolean, now: number): void {
    pane.readers.delete(file)
    pane.claimedFiles = pane.claimedFiles.filter((f) => f !== file)
    pane.fileMeta.delete(file)
    pane.badLines.delete(file)
    this.claimedGlobal.delete(file)
    if (warn) {
      pane.blacklisted.add(file)
      if (!pane.warned.has(file)) { console.warn('[telemetry] formato inesperado', file); pane.warned.add(file) }
    }
    pane.discovering = true
    pane.discoveryOpenedAt = now
  }

  private runDiscovery(pane: PaneState, now: number): void {
    if (pane.cliKind === 'other') return
    if (!pane.discovering) return
    if (now - pane.discoveryOpenedAt > DISCOVERY_MS) { pane.discovering = false; return }
    const candidates = pane.cliKind === 'claude' ? this.claudeCandidates(pane, now) : this.codexCandidates(pane, now)
    const r = updateMatcher(pane.matcher, candidates, pane.lastOutputAt, now, this.claimedGlobal, pane.spawnedAt)
    pane.matcher = r.state
    if (r.bound) this.bindFile(pane, r.bound, now)
  }

  private checkStaleBoundFiles(pane: PaneState, now: number): void {
    for (const file of [...pane.claimedFiles]) {
      const meta = pane.fileMeta.get(file)
      if (!meta) continue
      let size: number | null = null
      try { size = statSync(file).size } catch { size = null }
      if (size == null) {
        meta.missingSince ??= now
        if (now - meta.missingSince > REBIND_STALE_MS) this.unbindFile(pane, file, false, now)
        continue
      }
      meta.missingSince = null
      if (size > meta.lastSize) { meta.lastSize = size; meta.lastGrowthAt = now }
      else if (now - meta.lastGrowthAt > REBIND_STALE_MS && !pane.discovering) {
        // reabre descoberta p/ um arquivo ADICIONAL (ex.: /clear cria novo sessionId);
        // o arquivo atual permanece vinculado — totals somam todos os arquivos da vida do pane.
        pane.discovering = true
        pane.discoveryOpenedAt = now
      }
    }
  }

  private ingestClaude(pane: PaneState, file: string, lines: string[], now: number): void {
    let bad = pane.badLines.get(file) ?? 0
    for (const line of lines) {
      let malformed = false
      try { JSON.parse(line) } catch { malformed = true }
      const e = malformed ? null : parseClaudeLine(line)
      if (e) { pane.claudeAccum.add(e); pane.lastModel = e.model; bad = 0 }
      else if (malformed) { bad += 1 } // linha reconhecível (type!=='assistant' etc.) não conta como ruído
    }
    pane.badLines.set(file, bad)
    if (bad > BAD_LINES_LIMIT) this.unbindFile(pane, file, true, now)
  }

  private ingestCodex(pane: PaneState, file: string, lines: string[], now: number): void {
    let bad = pane.badLines.get(file) ?? 0
    for (const line of lines) {
      let malformed = false
      try { JSON.parse(line) } catch { malformed = true }
      const e = malformed ? null : parseCodexLine(line)
      if (e?.kind === 'tokens') {
        // cumulativo: substitui o total anterior do ARQUIVO, nunca soma.
        pane.codexTotals.set(file, { in_: e.in_, cachedIn: e.cachedIn, cacheWrite: e.cacheWrite, out: e.out })
        bad = 0
      } else if (e?.kind === 'meta') { bad = 0 }
      else if (malformed) { bad += 1 }
    }
    pane.badLines.set(file, bad)
    if (bad > BAD_LINES_LIMIT) this.unbindFile(pane, file, true, now)
  }

  private pollPane(pane: PaneState, now: number): void {
    if (pane.closed) return // congelado — nada a fazer até paneOpened/paneRemoved (§4.14)
    if (pane.claimedFiles.length > 0) this.checkStaleBoundFiles(pane, now)
    this.runDiscovery(pane, now)
    for (const file of [...pane.claimedFiles]) {
      const reader = pane.readers.get(file)
      if (!reader) continue
      const lines = reader.read()
      if (lines.length === 0) continue
      if (pane.cliKind === 'claude') this.ingestClaude(pane, file, lines, now)
      else if (pane.cliKind === 'codex') this.ingestCodex(pane, file, lines, now)
    }
  }

  private telemetryFor(pane: PaneState, now: number): PaneTelemetry {
    const base = { paneId: pane.id, updatedAt: now }
    if (pane.claimedFiles.length > 0 && pane.cliKind === 'claude') {
      const t = pane.claudeAccum.totals()
      let sum = 0; let anyPriced = false; let anyUnpriced = false
      for (const [model, mt] of t.perModel) {
        const c = computeCostUsd(model, mt)
        const hasTokens = mt.tokensIn > 0 || mt.tokensOut > 0 || mt.cacheRead > 0 || mt.cacheWrite > 0
        if (c === null) { if (hasTokens) anyUnpriced = true }
        else { anyPriced = true; sum += c }
      }
      return {
        ...base, source: 'claude', tokensIn: t.tokensIn, tokensOut: t.tokensOut,
        cacheRead: t.cacheRead, cacheWrite: t.cacheWrite,
        costUsd: anyPriced ? sum : null, costIncomplete: anyPriced && anyUnpriced,
        model: pane.lastModel, sessionFile: pane.claimedFiles[pane.claimedFiles.length - 1],
      }
    }
    if (pane.claimedFiles.length > 0 && pane.cliKind === 'codex') {
      let tokensIn = 0, tokensOut = 0, cacheRead = 0, cacheWrite = 0
      for (const t of pane.codexTotals.values()) { tokensIn += t.in_; tokensOut += t.out; cacheRead += t.cachedIn; cacheWrite += t.cacheWrite }
      return {
        ...base, source: 'codex', tokensIn, tokensOut, cacheRead, cacheWrite,
        costUsd: null, costIncomplete: false, model: pane.lastModel,
        sessionFile: pane.claimedFiles[pane.claimedFiles.length - 1],
      }
    }
    const unbound = pane.claimedFiles.length === 0
    const graceExpired = now - pane.spawnedAt > GRACE_MS
    if (pane.cliKind === 'other' || (unbound && graceExpired)) {
      return {
        ...base, source: 'estimate', tokensIn: 0, tokensOut: estimateTokensOut(pane.outputBytes),
        cacheRead: 0, cacheWrite: 0, costUsd: null, costIncomplete: false,
      }
    }
    return { ...base, source: 'none', tokensIn: 0, tokensOut: 0, cacheRead: 0, cacheWrite: 0, costUsd: null, costIncomplete: false }
  }

  private buildSnapshot(): TelemetrySnapshot {
    const now = this.now()
    const snap: TelemetrySnapshot = {}
    for (const pane of this.panes.values()) {
      // pane morto: emite o valor congelado em paneClosed em vez de recalcular (§4.14).
      snap[pane.id] = pane.closed && pane.frozen ? pane.frozen : this.telemetryFor(pane, now)
    }
    return snap
  }
}
