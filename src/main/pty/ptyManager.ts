import * as pty from 'node-pty'
import { resolveLauncher } from './resolveLauncher'

export interface SpawnOpts {
  id: string; command: string; args?: string[]; cwd: string
  env?: Record<string, string>; cols: number; rows: number
}
export interface PtySinks {
  onData: (id: string, data: string) => void
  onExit: (id: string, code: number, reason?: string) => void
}

export class PtyManager {
  private ptys = new Map<string, pty.IPty>()
  constructor(private sinks: PtySinks) {}

  spawn(o: SpawnOpts): void {
    try {
      const { file, args, windowsVerbatimArguments } = resolveLauncher(o.command, o.args ?? [])
      // Cores da TUI (Claude Code etc.): truecolor + force chalk; remove NO_COLOR se
      // o ambiente do Electron herdou (senão a TUI sai monotônica / “tudo branco”).
      const baseEnv: Record<string, string | undefined> = { ...process.env }
      delete baseEnv.NO_COLOR
      delete baseEnv.no_color
      const p = pty.spawn(file, windowsVerbatimArguments ? args.join(' ') : args, {
        name: 'xterm-256color',
        cols: o.cols,
        rows: o.rows,
        cwd: o.cwd,
        env: {
          ...baseEnv,
          TERM: process.env.TERM || 'xterm-256color',
          COLORTERM: process.env.COLORTERM || 'truecolor',
          FORCE_COLOR: process.env.FORCE_COLOR || '3',
          ...(o.env ?? {}),
        },
        useConptyDll: true,
        handleFlowControl: true,
      })
      const previous = this.ptys.get(o.id)
      this.ptys.set(o.id, p)
      p.onData((d) => { if (this.ptys.get(o.id) === p) this.sinks.onData(o.id, d) })
      p.onExit(({ exitCode }) => {
        if (this.ptys.get(o.id) !== p) return
        this.ptys.delete(o.id)
        this.sinks.onExit(o.id, exitCode, undefined)
      })
      previous?.kill()
    } catch (err) {
      this.sinks.onExit(o.id, 1, err instanceof Error ? err.message : String(err))
    }
  }

  write(id: string, data: string): void { this.ptys.get(id)?.write(data) }
  resize(id: string, cols: number, rows: number): void { this.ptys.get(id)?.resize(cols, rows) }
  kill(id: string): void { this.ptys.get(id)?.kill(); this.ptys.delete(id) }
  killAll(): void { for (const p of this.ptys.values()) p.kill(); this.ptys.clear() }
}
