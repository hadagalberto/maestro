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
import { resumeArgs } from '../cli/resume'
import { registerTerminalReader, unregisterTerminalReader } from '../queen/terminalRegistry'
import { useGrid } from '../store/gridStore'
import { nextRestart } from '../reliability/restart'
import { initialArm, armOnInput, noteOutput, onIdle } from '../notify/taskSignal'
import { nextStatus, type PaneSignal } from '../state/paneLifecycle'

const IDLE_MS = 4000
const SAVE_DEBOUNCE_MS = 5000   // salva 5s após o último output
const SAVE_FLOOR_MS = 15000     // ...mas no máximo 1 write a cada 15s

export function TerminalPane({ pane }: { pane: PaneConfig }) {
  const host = useRef<HTMLDivElement>(null)
  const restarts = useRef(0)
  const arm = useRef(initialArm())
  const idleTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    const el = host.current
    if (!el) return
    let disposed = false
    // emite um sinal de ciclo de vida para o gridStore (FSM pura)
    const sig = (s: PaneSignal) => {
      const g = useGrid.getState()
      g.setStatus(pane.id, nextStatus(g.status[pane.id] ?? 'starting', s))
    }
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

    // guard de fit: pane oculto (maximização de outro) tem dims 0 → cols/rows lixo
    // → pty:resize rejeitado pelo zod (positive()). O observer redispara ao reexibir.
    const safeFit = () => { if (el.clientWidth >= 2 && el.clientHeight >= 2) fit.fit() }

    // autosave debounced: 5s após o último output, com piso de 15s entre writes
    // (substitui o interval de 30s da F0). O save no unmount cobre o fechamento normal.
    let saveTimer: ReturnType<typeof setTimeout> | null = null
    let lastSave = 0
    const doSave = () => { saveTimer = null; lastSave = Date.now(); void window.term.invoke('scrollback:save', { id: pane.id, data: serialize.serialize() }) }
    const scheduleSave = () => {
      if (saveTimer) return
      saveTimer = setTimeout(doSave, Math.max(SAVE_DEBOUNCE_MS, SAVE_FLOOR_MS - (Date.now() - lastSave)))
    }

    async function start() {
      const saved = await window.term.invoke('scrollback:load', { id: pane.id })
      if (disposed) return
      if (typeof saved === 'string' && saved) term.write(saved)
      term.open(el!)
      safeFit()
      term.focus()
      registerTerminalReader(pane.id, () => serialize.serialize())

      // pula WebGL sob automação (Playwright seta navigator.webdriver): o renderer DOM
      // deixa o texto do terminal inspecionável no E2E. Sem efeito pro usuário real.
      // F9 (Config Geral): settings.lowGpu força o renderer DOM (sem WebGL) em máquinas fracas.
      if (!st.lowGpu && !navigator.webdriver && canEnableWebgl(pane.id)) {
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
        sig({ kind: 'output' })
        scheduleSave()
        arm.current = noteOutput(arm.current)
        if (idleTimer.current) clearTimeout(idleTimer.current)
        idleTimer.current = setTimeout(() => {
          const { fire, next } = onIdle(arm.current); arm.current = next
          sig(fire ? { kind: 'task-done' } : { kind: 'quiet' })
          if (fire) fireTaskDone()
        }, IDLE_MS)
      })
      // sinais explícitos do CLI: bell + OSC 9 (iTerm/WT, ignora 9;4 progress) + OSC 777
      term.onBell(() => { sig({ kind: 'task-done' }); fireTaskDone() })
      term.parser.registerOscHandler(9, (data) => { if (!data.startsWith('4;')) { sig({ kind: 'task-done' }); fireTaskDone() } return true })
      term.parser.registerOscHandler(777, () => { sig({ kind: 'task-done' }); fireTaskDone(); return true })
      cleanupExit = window.term.onPtyExit(pane.id, ({ code, reason }) => {
        if (idleTimer.current) { clearTimeout(idleTimer.current); idleTimer.current = null }
        arm.current = initialArm()
        useGrid.getState().setExited(pane.id, code)
        const { restart, delayMs } = nextRestart(pane.autoRestart, code, restarts.current)
        sig({ kind: 'exit', code, willRestart: restart })
        if (restart) {
          restarts.current += 1
          term.writeln(`\r\n\x1b[33m[reiniciando ${restarts.current}/3 em ${delayMs}ms…]\x1b[0m`)
          setTimeout(() => { if (!disposed) { useGrid.getState().clearExited(pane.id); sig({ kind: 'spawn' }); void window.term.invoke('pty:create', { id: pane.id, command: pane.command, args: [...(pane.args ?? []), ...resumeArgs(pane.command, pane.resumeId)], cwd: pane.cwd, env: pane.env, cols: term.cols, rows: term.rows, origin: pane.origin ?? 'user', projectRoot: pane.projectRoot, name: pane.name, parentId: pane.parentId, role: pane.role, profileId: pane.profileId }) } }, delayMs)
        } else {
          term.writeln(`\r\n\x1b[31m[processo terminou code=${code}${reason ? ' ' + reason : ''}]\x1b[0m`)
        }
      })
      term.onData((d) => { sig({ kind: 'input' }); arm.current = armOnInput(); void window.term.invoke('pty:write', { id: pane.id, data: d }) })

      try {
        sig({ kind: 'spawn' })
        await window.term.invoke('pty:create', {
          id: pane.id, command: pane.command,
          args: [...(pane.args ?? []), ...resumeArgs(pane.command, pane.resumeId)],
          cwd: pane.cwd,
          env: pane.env, cols: term.cols, rows: term.rows,
          origin: pane.origin ?? 'user', projectRoot: pane.projectRoot,
          name: pane.name, parentId: pane.parentId,
          role: pane.role, profileId: pane.profileId,
        })
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e)
        // TRUST_REQUIRED lança antes do spawn → sem pty:exit; emite exit sintético p/ ir a 'error'
        sig({ kind: 'exit', code: 1, willRestart: false })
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
      safeFit()
    })
    // tema "system": re-aplica quando o SO troca de esquema, sem reload
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    const onScheme = () => { if (useSettings.getState().settings.theme === 'system') term.options.theme = resolveTheme('system') }
    mq.addEventListener('change', onScheme)

    const ro = new ResizeObserver(() => {
      if (el.clientWidth < 2 || el.clientHeight < 2) return   // oculto por maximização: dims 0 → não redimensiona
      fit.fit()
      void window.term.invoke('pty:resize', { id: pane.id, cols: term.cols, rows: term.rows })
    })
    ro.observe(el)

    const focusOnDown = () => term.focus()
    el.addEventListener('mousedown', focusOnDown)

    return () => {
      disposed = true
      if (idleTimer.current) clearTimeout(idleTimer.current)
      if (saveTimer) clearTimeout(saveTimer)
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

  // Fundo do host alinhado ao tema do xterm (evita flash branco atrás do Claude).
  return <div ref={host} className="h-full w-full bg-[#0d1117]" />
}
