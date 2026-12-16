import { describe, expect, it, vi } from 'vitest'
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { fetchRegistryBytes } from './registryFetch'

describe('registry download boundary', () => {
  it('rejects an oversized declared response before reading and cancels its body', async () => {
    const pull = vi.fn()
    const cancel = vi.fn()
    const body = new ReadableStream({ pull, cancel }, { highWaterMark: 0 })
    const response = new Response(body, { headers: { 'Content-Length': '4' } })
    await expect(fetchRegistryBytes('https://example.invalid/item', 3, async () => response)).rejects.toThrow(/limite/)
    expect(pull).not.toHaveBeenCalled()
    expect(cancel).toHaveBeenCalledOnce()
    expect(body.locked).toBe(false)
  })

  it('caps decoded bytes and cancels an over-limit stream', async () => {
    const cancel = vi.fn()
    const fetchImpl = vi.fn(async () => new Response(new ReadableStream({
      start(controller) {
        controller.enqueue(Buffer.from('abc'))
        controller.enqueue(Buffer.from('def'))
      },
      cancel,
    }), { headers: { 'Content-Length': '3' } }))
    await expect(fetchRegistryBytes('https://example.invalid/item', 5, fetchImpl)).rejects.toThrow(/limite/)
    expect(cancel).toHaveBeenCalledOnce()
    expect(fetchImpl).toHaveBeenCalledWith('https://example.invalid/item', expect.objectContaining({ redirect: 'error', signal: expect.any(AbortSignal) }))
    expect(await fetchRegistryBytes('https://example.invalid/item', 3, async () => new Response('abc')))
      .toEqual(Buffer.from('abc'))
  })

  it('uses the same abort signal through body consumption', async () => {
    const ac = new AbortController()
    const fetchImpl = vi.fn(async (_url: string, opts: RequestInit) => new Response(new ReadableStream({
      start(controller) {
        controller.enqueue(Buffer.from('header received'))
        opts.signal!.addEventListener('abort', () => controller.error(opts.signal!.reason), { once: true })
      },
    })))
    const pending = fetchRegistryBytes('https://example.invalid/item', 32, fetchImpl, undefined, ac.signal)
    ac.abort(new Error('fixture canceled'))
    await expect(pending).rejects.toThrow('fixture canceled')
  })

  it('keeps local downloads within the configured directory even through a link', async () => {
    const fixture = mkdtempSync(join(tmpdir(), 'maestro-registry-'))
    try {
      const root = join(fixture, 'root')
      const sibling = join(fixture, 'sibling')
      mkdirSync(root)
      mkdirSync(sibling)
      writeFileSync(join(root, 'item.md'), 'in')
      writeFileSync(join(sibling, 'item.md'), 'out')
      symlinkSync(sibling, join(root, 'link'), 'junction')
      const base = pathToFileURL(root).href
      const fetchImpl = vi.fn()
      expect(await fetchRegistryBytes(base + '/item.md', 2, fetchImpl, base)).toEqual(Buffer.from('in'))
      await expect(fetchRegistryBytes(base + '/item.md', 1, fetchImpl, base)).rejects.toThrow(/limite/)
      await expect(fetchRegistryBytes(base + '/link/item.md', 4, fetchImpl, base)).rejects.toThrow(/fora da fonte/)
      expect(fetchImpl).not.toHaveBeenCalled()
    } finally { rmSync(fixture, { recursive: true, force: true }) }
  })
})
