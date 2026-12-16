import { describe, it, expect, afterEach, vi } from 'vitest'
import { mkdtempSync, rmSync, existsSync, readFileSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { generateImage, generateVideo, generateAudio, type FetchImpl } from './providers'

function jsonRes(body: unknown, ok = true): Response {
  return Response.json(body, { status: ok ? 200 : 500 })
}
function binRes(bytes: string, ok = true): Response {
  return new Response(bytes, { status: ok ? 200 : 500 })
}

describe('media/providers', () => {
  let tmpRoot: string
  afterEach(() => { if (tmpRoot) rmSync(tmpRoot, { recursive: true, force: true }) })

  function outDir(): string {
    tmpRoot = mkdtempSync(join(tmpdir(), 'maestro-media-providers-'))
    return join(tmpRoot, 'assets', 'generated')
  }

  it('generateImage(imageGoogle) grava PNG a partir do inlineData base64', async () => {
    const b64 = Buffer.from('fake-png').toString('base64')
    const fetchImpl: FetchImpl = (async (url: string) => {
      expect(url).toContain('generativelanguage.googleapis.com')
      return jsonRes({ candidates: [{ content: { parts: [{ inlineData: { data: b64 } }] } }] })
    }) as FetchImpl
    const dir = outDir()
    const { path } = await generateImage({ provider: 'imageGoogle', prompt: 'um gato', apiKey: 'k', outDir: dir }, fetchImpl)
    expect(existsSync(path)).toBe(true)
    expect(readFileSync(path).toString()).toBe('fake-png')
    expect(path.endsWith('.png')).toBe(true)
  })

  it('generateImage(imageGoogle) sem imagem na resposta → rejeita', async () => {
    const fetchImpl: FetchImpl = (async () => jsonRes({ candidates: [] })) as FetchImpl
    await expect(generateImage({ provider: 'imageGoogle', prompt: 'x', apiKey: 'k', outDir: outDir() }, fetchImpl))
      .rejects.toThrow(/sem imagem/)
  })

  it('generateImage(imageGoogle) manda a key no header x-goog-api-key, nunca na query string', async () => {
    const b64 = Buffer.from('fake-png-2').toString('base64')
    const fetchImpl: FetchImpl = (async (url: string, init?: RequestInit) => {
      expect(url).not.toContain('key=')
      expect((init?.headers as Record<string, string>)?.['x-goog-api-key']).toBe('minha-key-secreta')
      return jsonRes({ candidates: [{ content: { parts: [{ inlineData: { data: b64 } }] } }] })
    }) as FetchImpl
    const dir = outDir()
    await generateImage({ provider: 'imageGoogle', prompt: 'x', apiKey: 'minha-key-secreta', outDir: dir }, fetchImpl)
  })

  it('generateImage(imageGoogle) HTTP não-ok → rejeita com o status', async () => {
    const fetchImpl: FetchImpl = (async () => jsonRes({}, false)) as FetchImpl
    await expect(generateImage({ provider: 'imageGoogle', prompt: 'x', apiKey: 'k', outDir: outDir() }, fetchImpl))
      .rejects.toThrow(/HTTP 500/)
  })

  it('generateImage(imageOpenai) grava PNG a partir do b64_json e usa o size do aspect', async () => {
    const b64 = Buffer.from('fake-openai-png').toString('base64')
    let sentBody: { size?: string } = {}
    const fetchImpl: FetchImpl = (async (url: string, init?: RequestInit) => {
      expect(url).toBe('https://api.openai.com/v1/images/generations')
      sentBody = JSON.parse(init?.body as string)
      return jsonRes({ data: [{ b64_json: b64 }] })
    }) as FetchImpl
    const dir = outDir()
    const { path } = await generateImage({ provider: 'imageOpenai', prompt: 'um cão', aspect: '16:9', apiKey: 'k', outDir: dir }, fetchImpl)
    expect(readFileSync(path).toString()).toBe('fake-openai-png')
    expect(sentBody.size).toBe('1536x1024')
  })

  it('generateVideo(videoReplicate) síncrono (status já succeeded) baixa e grava mp4', async () => {
    const calls: string[] = []
    const fetchImpl: FetchImpl = (async (url: string) => {
      calls.push(String(url))
      if (String(url).includes('/models/bytedance/seedance-1-lite/predictions')) {
        return jsonRes({ status: 'succeeded', output: 'https://replicate.delivery/vid.mp4' })
      }
      return binRes('fake-mp4')
    }) as FetchImpl
    const dir = outDir()
    const { path } = await generateVideo({ provider: 'videoReplicate', prompt: 'um carro', apiKey: 'k', outDir: dir }, fetchImpl)
    expect(readFileSync(path).toString()).toBe('fake-mp4')
    expect(path.endsWith('.mp4')).toBe(true)
    expect(calls).toContain('https://replicate.delivery/vid.mp4')
  })

  it('generateVideo(videoReplicate) faz poll até succeeded via urls.get', async () => {
    let polled = 0
    const fetchImpl: FetchImpl = (async (url: string) => {
      const u = String(url)
      if (u.includes('/models/') && u.includes('/predictions') && !u.includes('/poll')) {
        return jsonRes({ status: 'starting', urls: { get: 'https://api.replicate.com/v1/predictions/poll' } })
      }
      if (u.includes('/poll')) {
        polled++
        if (polled < 2) return jsonRes({ status: 'processing', urls: { get: 'https://api.replicate.com/v1/predictions/poll' } })
        return jsonRes({ status: 'succeeded', output: 'https://fixture.replicate.delivery/vid2.mp4' })
      }
      return binRes('fake-mp4-2')
    }) as FetchImpl
    const dir = outDir()
    const { path } = await generateVideo({ provider: 'videoReplicate', prompt: 'x', apiKey: 'k', outDir: dir }, fetchImpl)
    expect(polled).toBeGreaterThanOrEqual(2)
    expect(readFileSync(path).toString()).toBe('fake-mp4-2')
  }, 15_000)

  it('generateVideo(videoReplicate) aceita model explícito e monta o path certo', async () => {
    let calledUrl = ''
    const fetchImpl: FetchImpl = (async (url: string) => {
      const u = String(url)
      if (u.includes('/predictions')) {
        calledUrl = u
        return jsonRes({ status: 'succeeded', output: 'https://replicate.delivery/vid3.mp4' })
      }
      return binRes('fake-mp4-3')
    }) as FetchImpl
    const dir = outDir()
    await generateVideo({ provider: 'videoReplicate', prompt: 'x', apiKey: 'k', outDir: dir, model: 'kling-v2.1' }, fetchImpl)
    expect(calledUrl).toBe('https://api.replicate.com/v1/models/kwaivgi/kling-v2.1/predictions')
  })

  it('generateVideo(videoReplicate) status failed → rejeita', async () => {
    const fetchImpl: FetchImpl = (async () => jsonRes({ status: 'failed', error: 'modelo indisponível' })) as FetchImpl
    await expect(generateVideo({ provider: 'videoReplicate', prompt: 'x', apiKey: 'k', outDir: outDir() }, fetchImpl))
      .rejects.toThrow(/geração falhou/)
  })

  it.each([
    { status: 'starting', urls: { get: 'https://poll.example.invalid/v1/predictions/fixture' } },
    { status: 'succeeded', output: 'https://replicate.delivery.example.invalid/fixture.mp4' },
    { status: 'succeeded', output: 'http://127.0.0.1:9999/fixture.mp4' },
  ])('rejects prediction links outside the documented endpoints', async (prediction) => {
    // https://replicate.com/docs/reference/http/#predictions.get
    // https://replicate.com/docs/topics/predictions/output-files/#output-file-domains
    const fetchImpl = vi.fn(async () => jsonRes(prediction))
    const dir = outDir()
    await expect(generateVideo({ provider: 'videoReplicate', prompt: 'fixture', apiKey: 'fixture-key', outDir: dir }, fetchImpl))
      .rejects.toThrow(/URL inesperada/)
    expect(fetchImpl).toHaveBeenCalledExactlyOnceWith(expect.stringMatching(/^https:\/\/api\.replicate\.com\//),
      expect.objectContaining({ redirect: 'error', signal: expect.any(AbortSignal) }))
    expect(existsSync(dir)).toBe(false)
  })

  it('cancels an advertised oversized download without writing an artifact', async () => {
    const cancel = vi.fn()
    const fetchImpl = vi.fn(async () => new Response(new ReadableStream({ cancel }), {
      headers: { 'content-length': String(32 * 1024 * 1024 + 1) },
    }))
    const dir = outDir()
    await expect(generateAudio({ provider: 'audioElevenlabs', text: 'fixture', apiKey: 'fixture-key', outDir: dir }, fetchImpl))
      .rejects.toThrow(/limite/)
    expect(cancel).toHaveBeenCalledOnce()
    expect(existsSync(dir)).toBe(false)
  })

  it('keeps a provider error body out of the caller-facing error', async () => {
    const key = 'fixture-provider-key'
    await expect(generateAudio({ provider: 'audioElevenlabs', text: 'fixture', apiKey: key, outDir: outDir() },
      async () => new Response('unexpected credential ' + key, { status: 403 })))
      .rejects.toThrow(/^ElevenLabs HTTP 403$/)
  })

  it('generateAudio(audioElevenlabs) grava mp3 a partir do arrayBuffer', async () => {
    const fetchImpl: FetchImpl = (async (url: string) => {
      expect(url).toContain('elevenlabs.io')
      return binRes('fake-mp3')
    }) as FetchImpl
    const dir = outDir()
    const { path } = await generateAudio({ provider: 'audioElevenlabs', text: 'olá mundo', apiKey: 'k', outDir: dir }, fetchImpl)
    expect(readFileSync(path).toString()).toBe('fake-mp3')
    expect(path.endsWith('.mp3')).toBe(true)
  })

  it('generateAudio(audioElevenlabs) usa o voiceId explícito no path quando informado', async () => {
    let calledUrl = ''
    const fetchImpl: FetchImpl = (async (url: string) => {
      calledUrl = String(url)
      return binRes('fake-mp3-voz')
    }) as FetchImpl
    const dir = outDir()
    await generateAudio({ provider: 'audioElevenlabs', text: 'x', apiKey: 'k', outDir: dir, voiceId: 'AbCdEf1234567890' }, fetchImpl)
    expect(calledUrl).toBe('https://api.elevenlabs.io/v1/text-to-speech/AbCdEf1234567890')
  })

  it('generateAudio(audioElevenlabs) HTTP não-ok → rejeita', async () => {
    const fetchImpl: FetchImpl = (async () => binRes('', false)) as FetchImpl
    await expect(generateAudio({ provider: 'audioElevenlabs', text: 'x', apiKey: 'k', outDir: outDir() }, fetchImpl))
      .rejects.toThrow(/HTTP 500/)
  })

  it('cada chamada grava um arquivo novo (nomes não colidem)', async () => {
    const b64 = Buffer.from('a').toString('base64')
    const fetchImpl: FetchImpl = (async () => jsonRes({ candidates: [{ content: { parts: [{ inlineData: { data: b64 } }] } }] })) as FetchImpl
    const dir = outDir()
    await generateImage({ provider: 'imageGoogle', prompt: 'x', apiKey: 'k', outDir: dir }, fetchImpl)
    await generateImage({ provider: 'imageGoogle', prompt: 'y', apiKey: 'k', outDir: dir }, fetchImpl)
    expect(readdirSync(dir)).toHaveLength(2)
  })
})
