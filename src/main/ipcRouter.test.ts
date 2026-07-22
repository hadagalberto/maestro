import { describe, it, expect, vi, beforeEach } from 'vitest'

// Captura os handlers registrados via ipcMain.handle para invocá-los direto.
const handlers = new Map<string, (e: unknown, raw: unknown) => unknown>()
vi.mock('electron', () => ({
  ipcMain: {
    handle: (ch: string, fn: (e: unknown, raw: unknown) => unknown) => handlers.set(ch, fn),
    on: () => {},
  },
  shell: { openExternal: vi.fn() },
  dialog: { showOpenDialog: vi.fn() },
}))
vi.mock('electron-store', () => ({ default: vi.fn(function () { return { get: () => undefined, set: vi.fn() } }) }))

import { registerIpc, type RouterDeps } from './ipcRouter'

function makeDeps(): { deps: RouterDeps; kill: ReturnType<typeof vi.fn>; del: ReturnType<typeof vi.fn> } {
  const kill = vi.fn()
  const del = vi.fn()
  const deps = {
    ptyHost: { kill },
    agentTree: { close: vi.fn() },
    scrollback: { delete: del, save: vi.fn(), load: vi.fn() },
    isTrustedSender: () => true,
  } as unknown as RouterDeps
  return { deps, kill, del }
}

beforeEach(() => handlers.clear())

describe('ipcRouter pty:kill (keepScrollback)', () => {
  it('sem keepScrollback → apaga o scrollback', () => {
    const { deps, kill, del } = makeDeps()
    registerIpc(deps)
    handlers.get('pty:kill')!({}, { id: 'pane-1' })
    expect(kill).toHaveBeenCalledWith('pane-1')
    expect(del).toHaveBeenCalledWith('pane-1')
  })
  it('keepScrollback:false → apaga o scrollback', () => {
    const { deps, del } = makeDeps()
    registerIpc(deps)
    handlers.get('pty:kill')!({}, { id: 'pane-1', keepScrollback: false })
    expect(del).toHaveBeenCalledWith('pane-1')
  })
  it('keepScrollback:true → NÃO apaga o scrollback', () => {
    const { deps, kill, del } = makeDeps()
    registerIpc(deps)
    handlers.get('pty:kill')!({}, { id: 'pane-1', keepScrollback: true })
    expect(kill).toHaveBeenCalledWith('pane-1')
    expect(del).not.toHaveBeenCalled()
  })
})
