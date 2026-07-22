import { useEffect, useRef } from 'react'
import { Terminal } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import { Unicode11Addon } from '@xterm/addon-unicode11'
import { SearchAddon } from '@xterm/addon-search'
import { SerializeAddon } from '@xterm/addon-serialize'
import { WebLinksAddon } from '@xterm/addon-web-links'
import { WebglAddon } from '@xterm/addon-webgl'
import '@xterm/xterm/css/xterm.css'
import type { PaneConfig } from '@shared/types'
import { resolveTheme } from './xtermTheme'
import { useSettings } from '../store/settingsStore'
import { canEnableWebgl, releaseWebgl } from './webglPool'
import { registerTerminalReader, unregisterTerminalReader } from '../queen/terminalRegistry'
import { useGrid } from '../store/gridStore'
import { nextRestart } from '../reliability/restart'
import { initialArm, armOnInput, noteOutput, onIdle } from '../notify/taskSignal'

const IDLE_MS = 4000

export function TerminalPane({ pane }: { pane: PaneConfig }) {
  const host = useRef<HTMLDivElement>(null)
  const restarts = useRef(0)
  const arm = useRef(initialArm())
  const idleTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    const el = host.current
    if (!el) return
    let disposed = false
    const fireTaskDone = () => {
      void window.term.invoke('app:notify', { title: 'Maestro — tarefa concluída', body: pane.name ?? pane.command, paneId: pane.id })
    }
    // settings do settingsStore (hidratado no boot); scrollback só se aplica a
    // panes novos — mutar em runtime trunca o buffer.
    const st = useSettings.getState().settings
    const term = new Terminal({
      fontFamily: st.fontFamily, fontSize: st.fontSize,
      scrollback: st.scrollback, allowProposedApi: true, theme: resolveTheme(st.theme),
    })
    const fit = new FitAddon()
    const serialize = new SerializeAddon()
    term.loadAddon(fit)
    term.loadAddon(new Unicode11Addon())
    term.unicode.activeVersion = '11' // ANTES de escrever
    term.loadAddon(new SearchAddon())
    term.loadAddon(serialize)
    term.loadAddon(new WebLinksAddon((_e, uri) => { void window.term.invoke('shell:openExternal', { url: uri }) }))

    let cleanupData = () => {}
    let cleanupExit = () => {}
    let webgl: WebglAddon | null = null

    async function start() {
      const saved = await window.term.invoke('scrollback:load', { id: pane.id })
      if (disposed) return
      if (typeof saved === 'string' && saved) term.write(saved)
      term.open(el!)
      fit.fit()
      term.focus()
      registerTerminalReader(pane.id, () => serialize.serialize())

      // pula WebGL sob automação (Playwright seta navigator.webdriver): o renderer DOM
      // deixa o texto do terminal inspecionável no E2E. Sem efeito pro usuário real.
      if (!navigator.webdriver && canEnableWebgl(pane.id)) {
        try {
          const addon = new WebglAddon()
          addon.onContextLoss(() => { addon.dispose(); webgl = null; releaseWebgl(pane.id) })
          term.loadAddon(addon)
          webgl = addon
        } catch {
          releaseWebgl(pane.id) // sem WebGL2: cai pro DOM renderer
        }
      }

      cleanupData = window.term.onPtyData(pane.id, ({ data }) => {
        term.write(data)
        arm.current = noteOutput(arm.current)
        if (idleTimer.current) clearTimeout(idleTimer.current)
        idleTimer.current = setTimeout(() => {
          const { fire, next } = onIdle(arm.current); arm.current = next
          if (fire) fireTaskDone()
        }, IDLE_MS)
      })
      // sinais explícitos do CLI: bell + OSC 9 (iTerm/WT, ignora 9;4 progress) + OSC 777
      term.onBell(() => fireTaskDone())
      term.parser.registerOscHandler(9, (data) => { if (!data.startsWith('4;')) fireTaskDone(); return true })
      term.parser.registerOscHandler(777, () => { fireTaskDone(); return true })
      cleanupExit = window.term.onPtyExit(pane.id, ({ code, reason }) => {
        if (idleTimer.current) { clearTimeout(idleTimer.current); idleTimer.current = null }
        arm.current = initialArm()
        useGrid.getState().setExited(pane.id, code)
        const { restart, delayMs } = nextRestart(pane.autoRestart, code, restarts.current)
        if (restart) {
          restarts.current += 1
          term.writeln(`\r\n\x1b[33m[reiniciando ${restarts.current}/3 em ${delayMs}ms…]\x1b[0m`)
          setTimeout(() => { if (!disposed) { useGrid.getState().clearExited(pane.id); void window.term.invoke('pty:create', { id: pane.id, command: pane.command, args: pane.args, cwd: pane.cwd, env: pane.env, cols: term.cols, rows: term.rows, origin: pane.origin ?? 'user', projectRoot: pane.projectRoot, name: pane.name, parentId: pane.parentId }) } }, delayMs)
        } else {
          term.writeln(`\r\n\x1b[31m[processo terminou code=${code}${reason ? ' ' + reason : ''}]\x1b[0m`)
        }
      })
      term.onData((d) => { arm.current = armOnInput(); void window.term.invoke('pty:write', { id: pane.id, data: d }) })

      try {
        await window.term.invoke('pty:create', {
          id: pane.id, command: pane.command, args: pane.args, cwd: pane.cwd,
          env: pane.env, cols: term.cols, rows: term.rows,
          origin: pane.origin ?? 'user', projectRoot: pane.projectRoot,
          name: pane.name, parentId: pane.parentId,
        })
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e)
        if (msg.includes('TRUST_REQUIRED')) term.writeln('\r\n\x1b[33m[pasta não confiável — confie no projeto para rodar este perfil]\x1b[0m')
        else term.writeln(`\r\n\x1b[31m[falha ao iniciar: ${msg}]\x1b[0m`)
      }
    }
    void start()

    // mudanças de settings em runtime: xterm 6 aceita mutação de options; o
    // fit.fit() na sequência evita cols/rows divergirem do PTY. scrollback fica
    // de fora (truncaria o buffer — só panes novos).
    const offSettings = useSettings.subscribe((s, prev) => {
      if (s.settings === prev.settings) return
      term.options.fontFamily = s.settings.fontFamily
      term.options.fontSize = s.settings.fontSize
      term.options.theme = resolveTheme(s.settings.theme)
      fit.fit()
    })
    // tema "system": re-aplica quando o SO troca de esquema, sem reload
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    const onScheme = () => { if (useSettings.getState().settings.theme === 'system') term.options.theme = resolveTheme('system') }
    mq.addEventListener('change', onScheme)

    // autosave: o unmount-save não roda no quit da janela — o intervalo de 30s
    // é o que garante durabilidade do scrollback (perda máxima aceita: 30s).
    const saveTimer = setInterval(() => {
      void window.term.invoke('scrollback:save', { id: pane.id, data: serialize.serialize() })
    }, 30_000)

    const ro = new ResizeObserver(() => {
      fit.fit()
      void window.term.invoke('pty:resize', { id: pane.id, cols: term.cols, rows: term.rows })
    })
    ro.observe(el)

    const focusOnDown = () => term.focus()
    el.addEventListener('mousedown', focusOnDown)

    return () => {
      disposed = true
      if (idleTimer.current) clearTimeout(idleTimer.current)
      clearInterval(saveTimer)
      offSettings()
      mq.removeEventListener('change', onScheme)
      ro.disconnect()
      el.removeEventListener('mousedown', focusOnDown)
      void window.term.invoke('scrollback:save', { id: pane.id, data: serialize.serialize() })
      cleanupData(); cleanupExit()
      unregisterTerminalReader(pane.id)
      webgl?.dispose(); releaseWebgl(pane.id)
      term.dispose()
    }
    // só pane.id: command/cwd/args/env são imutáveis por terminal; evita matar/respawnar o PTY
  }, [pane.id])

  return <div ref={host} className="h-full w-full" />
}
