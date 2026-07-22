import { render } from 'vitest-browser-react'
import { expect, test, vi, beforeEach } from 'vitest'
import type { Mock } from 'vitest'

// Headless chromium tem WebGL2, então o WebglAddon renderiza num <canvas>
// (sem nós de texto no DOM) e getByText não acha nada. Forçamos o DOM
// renderer do xterm fazendo o WebglAddon ser um no-op no ambiente de teste.
vi.mock('@xterm/addon-webgl', () => ({
  WebglAddon: class {
    activate() {}
    dispose() {}
    onContextLoss() {}
  },
}))

import { TerminalPane } from './TerminalPane'

let invoke: Mock

beforeEach(() => {
  invoke = vi.fn().mockResolvedValue(undefined)
  ;(window as unknown as { term: unknown }).term = {
    invoke,
    onPtyData: (_id: string, cb: (p: { data: string }) => void) => {
      ;(window as unknown as { __emit: (d: string) => void }).__emit = (d) => cb({ data: d })
      return () => {}
    },
    onPtyExit: () => () => {},
  }
})

test('escreve output do PTY no buffer do xterm', async () => {
  const screen = await render(<TerminalPane pane={{ id: 'p1', name: 'A', command: 'bash', cwd: '/tmp' }} />)
  await vi.waitFor(() => expect((window as unknown as { __emit?: unknown }).__emit).toBeTypeOf('function'))
  ;(window as unknown as { __emit: (d: string) => void }).__emit('READY\r\n')
  await expect.element(screen.getByText('READY')).toBeVisible()
})

// F3 §4.15 — único call site do renderer; sem role o AgentTree/Queen ficam inertes
test('pty:create repassa role do pane (spawn inicial)', async () => {
  await render(
    <TerminalPane
      pane={{ id: 'p-orch', name: 'Orch', command: 'claude', cwd: '/tmp', role: 'orchestrator' }}
    />,
  )
  await vi.waitFor(() => {
    const create = invoke.mock.calls.find((c) => c[0] === 'pty:create')
    expect(create).toBeTruthy()
    expect(create![1]).toMatchObject({ id: 'p-orch', role: 'orchestrator' })
  })
})

// F5 §4.16 — profileId flui pro main resolver role/skills no skillsAugment
test('pty:create repassa profileId do pane (spawn inicial)', async () => {
  await render(
    <TerminalPane
      pane={{ id: 'p-exec', name: 'Exec', command: 'claude', cwd: '/tmp', profileId: 'executor-1' }}
    />,
  )
  await vi.waitFor(() => {
    const create = invoke.mock.calls.find((c) => c[0] === 'pty:create')
    expect(create).toBeTruthy()
    expect(create![1]).toMatchObject({ id: 'p-exec', profileId: 'executor-1' })
  })
})

test('pty:create omite role quando pane não tem (retrocompat)', async () => {
  await render(<TerminalPane pane={{ id: 'p-plain', name: 'Shell', command: 'bash', cwd: '/tmp' }} />)
  await vi.waitFor(() => {
    const create = invoke.mock.calls.find((c) => c[0] === 'pty:create')
    expect(create).toBeTruthy()
    expect(create![1]).toMatchObject({ id: 'p-plain' })
    expect((create![1] as { role?: string }).role).toBeUndefined()
  })
})
