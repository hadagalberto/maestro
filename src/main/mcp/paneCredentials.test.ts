import { describe, expect, it } from 'vitest'
import { QueenAuth } from '../queen/auth'
import { augmentPaneMcp } from './inject'

const url = 'http://127.0.0.1:4517/mcp'
const admin = 'fixture-admin'

describe('main-process Queen environment', () => {
  it('leaves the spawn environment alone while Queen is unavailable', () => {
    const auth = new QueenAuth(admin)
    expect(augmentPaneMcp('claude', '.', undefined, auth, 'mcp.json', 'one')).toEqual({ args: [], env: {} })
  })

  it('connects a pane to the loopback URL and authenticates only as that pane', () => {
    const auth = new QueenAuth(admin)
    const aug = augmentPaneMcp('claude', '.', url, auth, 'mcp.json', 'one')
    // The process receives a normal MCP config path and a credential for its own identity.
    expect(aug.args).toEqual(['--mcp-config', 'mcp.json'])
    expect(aug.env.MAESTRO_MCP_URL).toBe(url)
    expect(auth.resolveToken('Bearer ' + aug.env.MAESTRO_MCP_TOKEN)).toEqual({ ok: true, terminalId: 'one' })
    expect(JSON.stringify(aug)).not.toContain(admin)
  })

  it('issues distinct credentials and refuses a previous credential after replacement', () => {
    const auth = new QueenAuth(admin)
    const credential = (id: string) => augmentPaneMcp('bash', '.', url, auth, null, id).env.MAESTRO_MCP_TOKEN
    const first = credential('one')
    const other = credential('two')
    const replacement = credential('one')
    expect(first).not.toBe(other)
    expect(auth.checkToken('Bearer ' + first)).toBe(false)
    expect(auth.resolveToken('Bearer ' + other)).toEqual({ ok: true, terminalId: 'two' })
    expect(auth.resolveToken('Bearer ' + replacement)).toEqual({ ok: true, terminalId: 'one' })
  })

  it('revokes a removed pane while leaving manual client access available', () => {
    const auth = new QueenAuth(admin)
    const aug = augmentPaneMcp('bash', '.', url, auth, null, 'one')
    auth.revokePaneToken('one')
    expect(auth.checkToken('Bearer ' + aug.env.MAESTRO_MCP_TOKEN)).toBe(false)
    expect(auth.resolveToken('Bearer ' + admin)).toEqual({ ok: true, terminalId: null })
  })
})
