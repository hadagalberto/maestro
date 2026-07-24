// Extração heurística/best-effort do "passo atual" de um pane a partir do tail do output
// do PTY. NÃO é uma leitura confiável do estado interno do agente — é a última linha
// não-vazia "significativa" vista no terminal (heurística de UI, mesmo espírito do cockpit
// Overclock). Pendurado no MESMO tap onData que já alimenta briefing.noteData/
// telemetry.paneOutput (ver statusService.ts) — não cria um segundo listener no PtyHostBridge.
//
// Puro/sem side-effects — testável em node (ver currentStep.test.ts).

// CSI ("\x1b[...letra"), charset select ("\x1b(B"), OSC ("\x1b]...BEL" ou "\x1b]...ESC\\") e
// demais controles C0 (exceto \n, \r, \t) — cobre o essencial do que xterm.js normalmente vê
// em saída de CLIs (cores, cursor, título de janela). Não é um parser ANSI completo.
const CSI_RE = /\x1b\[[0-9;?]*[ -/]*[@-~]/g
const OSC_RE = /\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g
const CHARSET_RE = /\x1b[()][A-Za-z0-9]/g
const OTHER_C0_RE = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g

export function stripAnsi(s: string): string {
  return s.replace(OSC_RE, '').replace(CSI_RE, '').replace(CHARSET_RE, '').replace(OTHER_C0_RE, '')
}

// Linhas de "ruído" que não valem como passo atual: vazias, só espaço, só desenho de caixa
// (bordas de spinner/box de CLIs tipo claude/codex) ou só um prompt solto (">", "$", "❯"…).
const BOX_DRAWING_ONLY_RE = /^[\s─-╿▀-▟░▒▓█▉▊▋▌▍▎▏]*$/
const PROMPT_ONLY_RE = /^[>$#%❯➜▶›»]+$/

export function isNoiseLine(line: string): boolean {
  const t = line.trim()
  if (t.length === 0) return true
  if (BOX_DRAWING_ONLY_RE.test(t)) return true
  if (PROMPT_ONLY_RE.test(t)) return true
  return false
}

export const CURRENT_STEP_MAX_LEN = 200
// carry sem newline pode crescer sem limite se a CLI nunca quebra linha (progress bar \r) —
// cap defensivo, best-effort (pode cortar no meio de uma sequência ANSI; sem consequência
// prática além de currentStep ocasionalmente não atualizar num chunk).
const CARRY_MAX_LEN = 4000

export interface StepFeedState {
  /** cauda incompleta (sem newline final) entre chunks — mesma ideia do TailReader. */
  carry: string
  step?: string
}

export const INITIAL_STEP_STATE: StepFeedState = { carry: '' }

/** Alimenta um chunk de output; devolve o novo estado (carry + currentStep atualizado). */
export function feedCurrentStep(state: StepFeedState, chunk: string): StepFeedState {
  const clean = stripAnsi(state.carry + chunk)
  const lines = clean.split('\n')
  let carry = lines.pop() ?? ''
  if (carry.length > CARRY_MAX_LEN) carry = carry.slice(-CARRY_MAX_LEN)

  let step = state.step
  for (const raw of lines) {
    const line = raw.replace(/\r+$/, '').trim()
    if (isNoiseLine(line)) continue
    step = line.length > CURRENT_STEP_MAX_LEN ? `${line.slice(0, CURRENT_STEP_MAX_LEN)}…` : line
  }
  return { carry, step }
}
