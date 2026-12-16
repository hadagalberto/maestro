import { describe, it, expect, vi, beforeEach } from 'vitest'
import { DEFAULT_CONFIG } from '@shared/types'

const { mockStore, data } = vi.hoisted(() => {
  const data: Record<string, unknown> = {}
  const mockStore = { get store() { return data }, get: (k: string) => data[k], set: vi.fn((k: string, v: unknown) => { data[k] = v }) }
  return { mockStore, data }
})
vi.mock('electron-store', () => ({ default: vi.fn(function () { return mockStore }) }))
import { ConfigStore } from './configStore'

beforeEach(() => { for (const k of Object.keys(data)) delete data[k]; mockStore.set.mockClear() })

describe('ConfigStore v3', () => {
  it('default quando vazio', () => { expect(new ConfigStore().get().schemaVersion).toBe(3) })
  it('migra v2 -> v3 removendo activeLayout/layoutSizes e preservando o resto', () => {
    data['config'] = {
      schemaVersion: 2, activeLayout: 'quad', layoutSizes: { 'grid-two': [50, 50] },
      panes: [{ id: 'p1', name: 'A', command: 'bash', cwd: '/tmp' }],
      settings: { ...DEFAULT_CONFIG.settings, fontSize: 17 },
      globalProfiles: { foo: { command: 'x', args: [] } },
      recentProjects: ['/proj'], currentProject: '/proj',
      trust: { trustedFolders: ['/t'], deniedFolders: [] },
    }
    const cs = new ConfigStore()
    const got = cs.get()
    expect(got.schemaVersion).toBe(3)
    expect((got as unknown as Record<string, unknown>)['activeLayout']).toBeUndefined()
    expect((got as unknown as Record<string, unknown>)['layoutSizes']).toBeUndefined()
    // resto preservado
    expect(got.panes).toEqual([{ id: 'p1', name: 'A', command: 'bash', cwd: '/tmp' }])
    expect(got.settings.fontSize).toBe(17)
    expect(got.globalProfiles).toEqual({ foo: { command: 'x', args: [] } })
    expect(got.recentProjects).toEqual(['/proj'])
    expect(got.currentProject).toBe('/proj')
    expect(got.trust).toEqual({ trustedFolders: ['/t'], deniedFolders: [] })
  })
  it('pushRecentProject dedup + cap + define current', () => {
    const cs = new ConfigStore()
    for (let i = 0; i < 12; i++) cs.pushRecentProject('/p' + i)
    cs.pushRecentProject('/p0')
    expect(cs.get().recentProjects.length).toBeLessThanOrEqual(10)
    expect(cs.get().recentProjects[0]).toBe('/p0')
    expect(cs.get().currentProject).toBe('/p0')
  })
  it('grant/revoke trust', () => {
    const cs = new ConfigStore()
    cs.grantTrust('/a'); expect(cs.get().trust.trustedFolders).toContain('/a')
    cs.revokeTrust('/a'); expect(cs.get().trust.trustedFolders).not.toContain('/a')
  })
  it('getOrCreateQueenToken gera uma vez e reusa', () => {
    const cs = new ConfigStore()
    const t1 = cs.getOrCreateQueenToken()
    expect(t1).toMatch(/^q1_[0-9a-f]{48}$/)
    expect(cs.getOrCreateQueenToken()).toBe(t1)
    expect(cs.get().queenToken).toBe(t1)
  })
  it('rotates the legacy admin credential once and preserves other stored fields', () => {
    const oldToken = '0'.repeat(48)
    data.config = { ...DEFAULT_CONFIG, currentProject: '/fixture', queenToken: oldToken }
    const token = new ConfigStore().getOrCreateQueenToken()
    expect(token).not.toBe(oldToken)
    expect(new ConfigStore().getOrCreateQueenToken()).toBe(token)
    expect(new ConfigStore().get().currentProject).toBe('/fixture')
  })
  it('queenPort default 4517', () => {
    expect(new ConfigStore().get().settings.queenPort).toBe(4517)
  })
})
