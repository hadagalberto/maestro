import { describe, it, expect, vi, beforeEach } from 'vitest'

const { mockStore, data } = vi.hoisted(() => {
  const data: Record<string, unknown> = {}
  const mockStore = { get: (k: string) => data[k], set: vi.fn((k: string, v: unknown) => { data[k] = v }) }
  return { mockStore, data }
})
vi.mock('electron-store', () => ({ default: vi.fn(function () { return mockStore }) }))

import { CatalogStore } from './catalogStore'
import type { CatalogIndex } from '@shared/skills'

beforeEach(() => { for (const k of Object.keys(data)) delete data[k]; mockStore.set.mockClear() })

const idx: CatalogIndex = { version: 1, updatedAt: '2026-01-01', items: [] }

describe('CatalogStore', () => {
  it('getCache devolve null quando não há cache', () => {
    const s = new CatalogStore()
    expect(s.getCache('https://a')).toBeNull()
  })

  it('setCache + getCache round-trip pro mesmo baseUrl', () => {
    const s = new CatalogStore()
    s.setCache('https://a', idx, 123)
    expect(s.getCache('https://a')).toEqual({ index: idx, fetchedAt: 123 })
  })

  it('baseUrl diferente do cache → null', () => {
    const s = new CatalogStore()
    s.setCache('https://a', idx, 123)
    expect(s.getCache('https://b')).toBeNull()
  })

  it('pushInstall registra MRU com cap de 100', () => {
    const s = new CatalogStore()
    for (let i = 0; i < 105; i++) s.pushInstall(`skill-${i}`, 'claude')
    const installs = s.listInstalls()
    expect(installs).toHaveLength(100)
    expect(installs[0].id).toBe('skill-5') // os 5 mais antigos foram descartados
    expect(installs[installs.length - 1].id).toBe('skill-104')
  })
})
