import { describe, it, expect, vi } from 'vitest'
import { testConnectivity, type FetchImpl } from './testRemote'
import type { RemoteProviderConfig } from '@shared/providers'

function provider(baseUrl: string): RemoteProviderConfig {
  return { id: 'p1', name: 'Test', baseUrl, models: ['m1'] }
}

describe('testConnectivity', () => {
  it('HTTP 2xx → ok:true', async () => {
    const fetchImpl = vi.fn(async () => new Response(null, { status: 200 })) as unknown as FetchImpl
    const r = await testConnectivity(provider('https://api.example.com/v1'), 'sk-secret', fetchImpl)
    expect(r).toEqual({ ok: true, message: 'conectado (HTTP 2xx)' })
  })

  it('HTTP 401 → ok:false, key rejeitada', async () => {
    const fetchImpl = vi.fn(async () => new Response(null, { status: 401 })) as unknown as FetchImpl
    const r = await testConnectivity(provider('https://api.example.com/v1'), 'sk-secret', fetchImpl)
    expect(r.ok).toBe(false)
    expect(r.message).toMatch(/key rejeitada \(HTTP 401\)/)
  })

  it('HTTP 403 → ok:false, key rejeitada', async () => {
    const fetchImpl = vi.fn(async () => new Response(null, { status: 403 })) as unknown as FetchImpl
    const r = await testConnectivity(provider('https://api.example.com/v1'), 'sk-secret', fetchImpl)
    expect(r.ok).toBe(false)
    expect(r.message).toMatch(/HTTP 403/)
  })

  it('outro status HTTP → ok:false, mensagem com o código', async () => {
    const fetchImpl = vi.fn(async () => new Response(null, { status: 500 })) as unknown as FetchImpl
    const r = await testConnectivity(provider('https://api.example.com/v1'), 'sk-secret', fetchImpl)
    expect(r).toEqual({ ok: false, message: 'HTTP 500' })
  })

  it('timeout/erro de rede → ok:false, não alcançável, sem a key na mensagem', async () => {
    const fetchImpl = vi.fn(async () => { throw new Error('The operation was aborted due to timeout') }) as unknown as FetchImpl
    const r = await testConnectivity(provider('https://api.example.com/v1'), 'sk-super-secret-key', fetchImpl)
    expect(r.ok).toBe(false)
    expect(r.message).toMatch(/^não alcançável:/)
    expect(r.message).not.toContain('sk-super-secret-key')
  })

  it('mensagem de erro longa é truncada a ~120 chars', async () => {
    const longMsg = 'x'.repeat(300)
    const fetchImpl = vi.fn(async () => { throw new Error(longMsg) }) as unknown as FetchImpl
    const r = await testConnectivity(provider('https://api.example.com/v1'), 'sk-1', fetchImpl)
    expect(r.ok).toBe(false)
    expect(r.message!.length).toBeLessThan(140)
  })

  it('http remoto (não-loopback) é recusado antes de chamar fetch', async () => {
    const fetchImpl = vi.fn(async () => new Response(null, { status: 200 })) as unknown as FetchImpl
    const r = await testConnectivity(provider('http://api.example.com/v1'), 'sk-1', fetchImpl)
    expect(r).toEqual({ ok: false, message: 'use https' })
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it('http localhost/127.0.0.1 é permitido (Ollama/LM Studio)', async () => {
    const fetchImpl = vi.fn(async () => new Response(null, { status: 200 })) as unknown as FetchImpl
    const r1 = await testConnectivity(provider('http://localhost:11434'), 'sk-1', fetchImpl)
    expect(r1.ok).toBe(true)
    const r2 = await testConnectivity(provider('http://127.0.0.1:11434'), 'sk-1', fetchImpl)
    expect(r2.ok).toBe(true)
  })

  it('key nunca aparece na URL/mensagem — só no header Authorization', async () => {
    const seenUrls: string[] = []
    const fetchImpl = vi.fn(async (url: string | URL) => {
      seenUrls.push(String(url))
      return new Response(null, { status: 200 })
    }) as unknown as FetchImpl
    const r = await testConnectivity(provider('https://api.example.com/v1/'), 'sk-secret-abc', fetchImpl)
    expect(r.ok).toBe(true)
    expect(seenUrls[0]).toBe('https://api.example.com/v1/models')
    expect(seenUrls[0]).not.toContain('sk-secret-abc')
  })

  it('remove barra final do baseUrl antes de concatenar /models', async () => {
    const seenUrls: string[] = []
    const fetchImpl = vi.fn(async (url: string | URL) => {
      seenUrls.push(String(url))
      return new Response(null, { status: 200 })
    }) as unknown as FetchImpl
    await testConnectivity(provider('https://api.example.com/v1///'), 'sk-1', fetchImpl)
    expect(seenUrls[0]).toBe('https://api.example.com/v1/models')
  })

  it('never follows a provider redirect carrying a credential', async () => {
    const fetchImpl = vi.fn(async (_url: string, init: RequestInit) => init.redirect === 'manual'
      ? new Response(null, { status: 302, headers: { Location: 'http://api.example.invalid/models' } })
      : new Response(null, { status: 200 }))
    expect(await testConnectivity(provider('https://api.example.invalid/v1'), 'fixture-key', fetchImpl as FetchImpl))
      .toEqual({ ok: false, message: 'HTTP 302' })
  })

  it('rejects non-HTTP protocols and keeps credentials from exception messages', async () => {
    const key = 'fixture-api-key'
    const fetchImpl = vi.fn(async () => { throw new Error(`unexpected header value ${key}`) })
    expect(await testConnectivity(provider('file:///fixture'), key, fetchImpl)).toMatchObject({ ok: false })
    expect(fetchImpl).not.toHaveBeenCalled()
    const result = await testConnectivity(provider('https://api.example.invalid'), key, fetchImpl)
    expect(result.message).not.toContain(key)
  })
})
