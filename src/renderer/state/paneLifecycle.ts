// Máquina de estados PURA do ciclo de vida de um pane (mesmo estilo de
// notify/taskSignal.ts): sem side-effects, testável em node. Deriva o estado
// visível a partir dos sinais que o TerminalPane já recebe (spawn, output,
// input, idle/task-done, exit). Nenhum timer novo é criado aqui.
export type PaneStatus =
  | 'starting' // iniciando: pty:create enviado, nenhum output ainda
  | 'working' // trabalhando: output fluindo (boot ou ciclo input→output)
  | 'idle' // ocioso: 4s de silêncio sem ciclo armado completo
  | 'done' // concluído: BEL/OSC 9/OSC 777, idle-fire do taskSignal, ou exit 0
  | 'error' // erro: exit code ≠ 0 (sem restart pendente)
  | 'closing' // fechando: usuário pediu fechar; some ao remover o pane
  | 'hibernated' // hibernado: PTY morto, scrollback preservado

export type PaneSignal =
  | { kind: 'spawn' } // pty:create enviado (inclui respawn/acordar)
  | { kind: 'output' } // chunk em onPtyData
  | { kind: 'input' } // term.onData (usuário digitou)
  | { kind: 'task-done' } // BEL / OSC 9 (≠9;4) / OSC 777 / onIdle fire=true
  | { kind: 'quiet' } // timer IDLE_MS expirou com fire=false
  | { kind: 'exit'; code: number; willRestart: boolean }
  | { kind: 'closing' }
  | { kind: 'hibernate' }

// spawn→starting (de qualquer estado) · output: starting|idle|done→working ·
// input→working · task-done→done · quiet: working→idle (demais inalterados) ·
// exit: willRestart→starting ; code===0→done ; senão→error ·
// closing→closing (absorvente: uma vez fechando, output/input tardios não o revivem) ·
// hibernate→hibernated
export function nextStatus(cur: PaneStatus, sig: PaneSignal): PaneStatus {
  switch (sig.kind) {
    case 'spawn':
      return 'starting'
    case 'hibernate':
      return 'hibernated'
    case 'closing':
      return 'closing'
    case 'exit':
      if (sig.willRestart) return 'starting'
      return sig.code === 0 ? 'done' : 'error'
    case 'task-done':
      return cur === 'closing' ? 'closing' : 'done'
    case 'input':
      return cur === 'closing' ? 'closing' : 'working'
    case 'output':
      return cur === 'starting' || cur === 'idle' || cur === 'done' ? 'working' : cur
    case 'quiet':
      return cur === 'working' ? 'idle' : cur
  }
}

const COLOR: Record<PaneStatus, string> = {
  starting: '#eab308',
  working: '#3fb950',
  idle: '#38bdf8',
  done: '#a78bfa',
  error: '#f87171',
  closing: '#71717a',
  hibernated: '#52525b',
}

const LABEL: Record<PaneStatus, string> = {
  starting: 'iniciando',
  working: 'trabalhando',
  idle: 'ocioso',
  done: 'concluído',
  error: 'erro',
  closing: 'fechando',
  hibernated: 'hibernado',
}

export function statusColor(s: PaneStatus): string {
  return COLOR[s]
}
export function statusLabel(s: PaneStatus): string {
  return LABEL[s]
}
