// Chamada HTTP real (fetch) aos providers de mídia + gravação do artefato no workspace do
// projeto. Camada pura (sem config/key/allowlist — isso é responsabilidade do handler da
// tool em queen/tools.ts, mesmo split que testRemote.ts/testConnectivity tem em relação ao
// ProvidersStore). `fetchImpl` é injetável (default = fetch global) — mesmo molde de
// FetchImpl em @main/providers/testRemote.ts, para permitir mock em teste sem rede real.
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'

export type FetchImpl = typeof fetch

export interface GenerateImageOpts {
  provider: 'imageGoogle' | 'imageOpenai'
  prompt: string
  aspect?: string
  apiKey: string
  outDir: string
}
export interface GenerateVideoOpts {
  provider: 'videoReplicate'
  prompt: string
  apiKey: string
  outDir: string
}
export interface GenerateAudioOpts {
  provider: 'audioElevenlabs'
  text: string
  apiKey: string
  outDir: string
}

async function saveArtifact(outDir: string, ext: string, data: Buffer): Promise<string> {
  await mkdir(outDir, { recursive: true })
  const name = `${Date.now()}-${randomUUID().slice(0, 8)}.${ext}`
  const full = join(outDir, name)
  await writeFile(full, data)
  return full
}

function aspectToOpenAiSize(aspect?: string): string {
  if (aspect === '16:9') return '1792x1024'
  if (aspect === '9:16') return '1024x1792'
  return '1024x1024'
}

// aspectRatio aceito pela API Gemini de imagem — repassa direto quando reconhecido, senão
// deixa o default do modelo decidir (omite o campo).
const GEMINI_ASPECTS = new Set(['1:1', '16:9', '9:16', '4:3', '3:4'])

export async function generateImage(opts: GenerateImageOpts, fetchImpl: FetchImpl = fetch): Promise<{ path: string }> {
  if (opts.provider === 'imageOpenai') {
    const res = await fetchImpl('https://api.openai.com/v1/images/generations', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${opts.apiKey}` },
      body: JSON.stringify({ model: 'gpt-image-1', prompt: opts.prompt, size: aspectToOpenAiSize(opts.aspect), n: 1 }),
    })
    if (!res.ok) throw new Error(`OpenAI image HTTP ${res.status}`)
    const body = (await res.json()) as { data?: { b64_json?: string }[] }
    const b64 = body.data?.[0]?.b64_json
    if (!b64) throw new Error('OpenAI image: resposta sem imagem')
    return { path: await saveArtifact(opts.outDir, 'png', Buffer.from(b64, 'base64')) }
  }

  // imageGoogle — Gemini (generateContent com responseModalities incluindo IMAGE)
  const genConfig = opts.aspect && GEMINI_ASPECTS.has(opts.aspect)
    ? { responseModalities: ['IMAGE'], imageConfig: { aspectRatio: opts.aspect } }
    : { responseModalities: ['IMAGE'] }
  const res = await fetchImpl(
    `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-image:generateContent?key=${opts.apiKey}`,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ contents: [{ parts: [{ text: opts.prompt }] }], generationConfig: genConfig }),
    },
  )
  if (!res.ok) throw new Error(`Google image HTTP ${res.status}`)
  const body = (await res.json()) as { candidates?: { content?: { parts?: { inlineData?: { data?: string } }[] } }[] }
  const b64 = body.candidates?.[0]?.content?.parts?.find((p) => p.inlineData?.data)?.inlineData?.data
  if (!b64) throw new Error('Google image: resposta sem imagem')
  return { path: await saveArtifact(opts.outDir, 'png', Buffer.from(b64, 'base64')) }
}

interface ReplicatePrediction {
  status?: string
  output?: string | string[]
  urls?: { get?: string }
  error?: string
}

// Replicate roda async: `Prefer: wait` pede ao servidor pra aguardar até ~60s e devolver
// já resolvido; se ainda estiver `starting`/`processing`, faz poll curto no urls.get.
async function resolveReplicateOutput(
  first: ReplicatePrediction,
  apiKey: string,
  fetchImpl: FetchImpl,
  maxPolls = 30,
  delayMs = 1000,
): Promise<string | null> {
  let cur = first
  let tries = 0
  while (cur.status !== 'succeeded' && cur.status !== 'failed' && cur.status !== 'canceled' && cur.urls?.get && tries < maxPolls) {
    await new Promise((r) => setTimeout(r, delayMs))
    const poll = await fetchImpl(cur.urls.get, { headers: { authorization: `Bearer ${apiKey}` } })
    if (!poll.ok) throw new Error(`Replicate poll HTTP ${poll.status}`)
    cur = (await poll.json()) as ReplicatePrediction
    tries++
  }
  if (cur.status !== 'succeeded') return null
  const out = cur.output
  return Array.isArray(out) ? (out[out.length - 1] ?? null) : (out ?? null)
}

export async function generateVideo(opts: GenerateVideoOpts, fetchImpl: FetchImpl = fetch): Promise<{ path: string }> {
  const res = await fetchImpl('https://api.replicate.com/v1/predictions', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${opts.apiKey}`, prefer: 'wait' },
    body: JSON.stringify({ input: { prompt: opts.prompt } }),
  })
  if (!res.ok) throw new Error(`Replicate HTTP ${res.status}`)
  const body = (await res.json()) as ReplicatePrediction
  const output = await resolveReplicateOutput(body, opts.apiKey, fetchImpl)
  if (!output) throw new Error(body.error ?? 'Replicate: geração sem output')
  const bin = await fetchImpl(output)
  if (!bin.ok) throw new Error(`Replicate download HTTP ${bin.status}`)
  const buf = Buffer.from(await bin.arrayBuffer())
  return { path: await saveArtifact(opts.outDir, 'mp4', buf) }
}

export async function generateAudio(opts: GenerateAudioOpts, fetchImpl: FetchImpl = fetch): Promise<{ path: string }> {
  // Voz default (Rachel) — sem picker de voice_id nesta fase (aditivo futuro).
  const res = await fetchImpl('https://api.elevenlabs.io/v1/text-to-speech/21m00Tcm4TlvDq8ikWAM', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'xi-api-key': opts.apiKey },
    body: JSON.stringify({ text: opts.text, model_id: 'eleven_multilingual_v2' }),
  })
  if (!res.ok) throw new Error(`ElevenLabs HTTP ${res.status}`)
  const buf = Buffer.from(await res.arrayBuffer())
  return { path: await saveArtifact(opts.outDir, 'mp3', buf) }
}
