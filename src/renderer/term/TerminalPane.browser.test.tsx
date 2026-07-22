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

// F9 (Config Geral) — espiona canEnableWebgl para provar que settings.lowGpu pula o gate,
// sem depender de WebGL2 real no browser headless.
vi.mock('./webglPool', () => ({
  canEnableWebgl: vi.fn(() => true),
  releaseWebgl: vi.fn(),
}))

import { TerminalPane } from './TerminalPane'
import { canEnableWebgl } from './webglPool'
import { useSettings } from '../store/settingsStore'
import { DEFAULT_CONFIG } from '@shared/types'

let invoke: Mock

beforeEach(() => {
  invoke = vi.fn().mockResolvedValue(undefined)
  vi.mocked(canEnableWebgl).mockClear()
  useSettings.setState({ settings: { ...DEFAULT_CONFIG.settings } })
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

// F9 (Config Geral) — low-gpu: nunca tenta habilitar WebGL no terminal.
test('settings.lowGpu true pula canEnableWebgl (fica no renderer DOM)', async () => {
  // idem: força navigator.webdriver=false pra isolar o gate de lowGpu do de automação.
  const original = Object.getOwnPropertyDescriptor(Navigator.prototype, 'webdriver')
  Object.defineProperty(navigator, 'webdriver', { value: false, configurable: true })
  try {
    useSettings.setState({ settings: { ...DEFAULT_CONFIG.settings, lowGpu: true } })
    await render(<TerminalPane pane={{ id: 'p-lowgpu', name: 'A', command: 'bash', cwd: '/tmp' }} />)
    await vi.waitFor(() => expect(invoke.mock.calls.some((c) => c[0] === 'pty:create')).toBe(true))
    expect(canEnableWebgl).not.toHaveBeenCalled()
  } finally {
    if (original) Object.defineProperty(navigator, 'webdriver', original)
    else delete (navigator as { webdriver?: boolean }).webdriver
  }
})

test('settings.lowGpu false (default) chama canEnableWebgl normalmente', async () => {
  // ambiente de teste roda sob Playwright (navigator.webdriver=true), que por si só já
  // pula o WebGL (linha ao lado da checagem de lowGpu) — força false pra isolar o gate
  // sob teste (settings.lowGpu) do gate de automação (navigator.webdriver).
  const original = Object.getOwnPropertyDescriptor(Navigator.prototype, 'webdriver')
  Object.defineProperty(navigator, 'webdriver', { value: false, configurable: true })
  try {
    await render(<TerminalPane pane={{ id: 'p-gpu', name: 'A', command: 'bash', cwd: '/tmp' }} />)
    await vi.waitFor(() => expect(canEnableWebgl).toHaveBeenCalledWith('p-gpu'))
  } finally {
    if (original) Object.defineProperty(navigator, 'webdriver', original)
    else delete (navigator as { webdriver?: boolean }).webdriver
  }
})
