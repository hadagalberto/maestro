// Chamada HTTP real (fetch) aos providers de mídia + gravação do artefato no workspace do
// projeto. Camada pura (sem config/key/allowlist — isso é responsabilidade do handler da
// tool em queen/tools.ts, mesmo split que testRemote.ts/testConnectivity tem em relação ao
// ProvidersStore). `fetchImpl` é injetável (default = fetch global) — mesmo molde de
// FetchImpl em @main/providers/testRemote.ts, para permitir mock em teste sem rede real.
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import { readResponseBytes } from '../readResponseBytes'

export type FetchImpl = typeof fetch
const MAX_IMAGE_JSON = 32 * 1024 * 1024
const MAX_AUDIO_BYTES = 32 * 1024 * 1024
const MAX_VIDEO_BYTES = 128 * 1024 * 1024
const MAX_PREDICTION_JSON = 1024 * 1024

async function request(fetchImpl: FetchImpl, url: string, label: string, init: RequestInit): Promise<Response> {
  let response: Response
  try { response = await fetchImpl(url, { ...init, redirect: 'error' }) }
  catch { throw new Error(`${label}: falha na requisição`) }
  if (!response.ok) {
    void response.body?.cancel().catch(() => {})
    throw new Error(`${label} HTTP ${response.status}`)
  }
  return response
}

async function readJson<T>(response: Response, limit: number): Promise<T> {
  const content = await readResponseBytes(response, limit)
  try { return JSON.parse(content.toString('utf8')) as T }
  catch { throw new Error('resposta JSON inválida do provedor') }
}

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
  model?: ReplicateVideoModel
}
export interface GenerateAudioOpts {
  provider: 'audioElevenlabs'
  text: string
  apiKey: string
  outDir: string
  voiceId?: string
}

async function saveArtifact(outDir: string, ext: string, data: Buffer): Promise<string> {
  await mkdir(outDir, { recursive: true })
  const name = `${Date.now()}-${randomUUID().slice(0, 8)}.${ext}`
  const full = join(outDir, name)
  await writeFile(full, data)
  return full
}

// gpt-image-1 só aceita 1024x1024 / 1536x1024 / 1024x1536 / auto — os tamanhos 1792x1024 e
// 1024x1792 são do DALL-E 3 e retornam 400 em gpt-image-1.
function aspectToOpenAiSize(aspect?: string): string {
  if (aspect === '16:9') return '1536x1024'
  if (aspect === '9:16') return '1024x1536'
  return '1024x1024'
}

// aspectRatio aceito pela API Gemini de imagem — repassa direto quando reconhecido, senão
// deixa o default do modelo decidir (omite o campo).
const GEMINI_ASPECTS = new Set(['1:1', '16:9', '9:16', '4:3', '3:4'])

export async function generateImage(opts: GenerateImageOpts, fetchImpl: FetchImpl = fetch): Promise<{ path: string }> {
  const signal = AbortSignal.timeout(120_000)
  if (opts.provider === 'imageOpenai') {
    const res = await request(fetchImpl, 'https://api.openai.com/v1/images/generations', 'OpenAI image', {
      signal,
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${opts.apiKey}` },
      body: JSON.stringify({ model: 'gpt-image-1', prompt: opts.prompt, size: aspectToOpenAiSize(opts.aspect), n: 1 }),
    })
    const body = await readJson<{ data?: { b64_json?: string }[] } | null>(res, MAX_IMAGE_JSON)
    const b64 = body?.data?.[0]?.b64_json
    if (!b64) throw new Error('OpenAI image: resposta sem imagem')
    return { path: await saveArtifact(opts.outDir, 'png', Buffer.from(b64, 'base64')) }
  }

  // imageGoogle — Gemini (generateContent com responseModalities incluindo IMAGE). Algumas
  // versões do modelo rejeitam responseModalities: ['IMAGE'] sozinho — exige TEXT + IMAGE.
  const genConfig = opts.aspect && GEMINI_ASPECTS.has(opts.aspect)
    ? { responseModalities: ['TEXT', 'IMAGE'], imageConfig: { aspectRatio: opts.aspect } }
    : { responseModalities: ['TEXT', 'IMAGE'] }
  const res = await request(
    fetchImpl,
    'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-image:generateContent',
    'Google image',
    {
      signal,
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': opts.apiKey },
      body: JSON.stringify({ contents: [{ parts: [{ text: opts.prompt }] }], generationConfig: genConfig }),
    },
  )
  const body = await readJson<{ candidates?: { content?: { parts?: { inlineData?: { data?: string } }[] } }[] } | null>(res, MAX_IMAGE_JSON)
  const parts = body?.candidates?.[0]?.content?.parts
  const b64 = Array.isArray(parts) ? parts.find((p) => p?.inlineData?.data)?.inlineData?.data : undefined
  if (!b64) throw new Error('Google image: resposta sem imagem')
  return { path: await saveArtifact(opts.outDir, 'png', Buffer.from(b64, 'base64')) }
}

interface ReplicatePrediction {
  status?: string
  output?: string | string[]
  urls?: { get?: string }
}

// Allowlist de modelos oficiais Replicate para video_generate — o enum na tool (queen/tools.ts)
// é a allowlist real; isso aqui só resolve o id pro path do modelo. seedance-1-lite é o default
// (mais barato/rápido, bom para smoke test).
export const REPLICATE_VIDEO_MODELS = {
  'seedance-1-lite': 'bytedance/seedance-1-lite',
  'kling-v2.1': 'kwaivgi/kling-v2.1',
  'wan-2.2-t2v-fast': 'wan-video/wan-2.2-t2v-fast',
} as const
export type ReplicateVideoModel = keyof typeof REPLICATE_VIDEO_MODELS

// Replicate roda async: `Prefer: wait` pede ao servidor pra aguardar até ~60s e devolver já
// resolvido; se ainda estiver `starting`/`processing`, faz poll no urls.get. Kling/Seedance
// levam rotineiramente 2-5min — orçamento de ~5min (150 x 2s).
async function resolveReplicateOutput(
  first: ReplicatePrediction,
  apiKey: string,
  fetchImpl: FetchImpl,
  signal: AbortSignal,
  maxPolls = 150,
  delayMs = 2000,
): Promise<string | null> {
  let cur = first
  let tries = 0
  while (cur.status !== 'succeeded' && cur.status !== 'failed' && cur.status !== 'canceled' && cur.urls?.get && tries < maxPolls) {
    // https://replicate.com/docs/reference/http/#predictions.get
    const url = checkedReplicateUrl(cur.urls.get, false)
    await delay(delayMs, undefined, { signal })
    const poll = await request(fetchImpl, url, 'Replicate poll', { signal, headers: { authorization: `Bearer ${apiKey}` } })
    cur = (await readJson<ReplicatePrediction | null>(poll, MAX_PREDICTION_JSON)) ?? {}
    tries++
  }
  if (cur.status === 'succeeded') {
    const out = cur.output
    return Array.isArray(out) ? (out[out.length - 1] ?? null) : (out ?? null)
  }
  if (cur.status !== 'failed' && cur.status !== 'canceled') {
    throw new Error('Replicate: timeout aguardando o Replicate')
  }
  throw new Error(`Replicate: geração ${cur.status === 'canceled' ? 'cancelada' : 'falhou'}`)
}

function checkedReplicateUrl(raw: string, output: boolean): string {
  const url = new URL(raw)
  // https://replicate.com/docs/topics/predictions/output-files/#output-file-domains
  const hostAllowed = output
    ? url.hostname === 'replicate.delivery' || url.hostname.endsWith('.replicate.delivery')
    : url.hostname === 'api.replicate.com' && /^\/v1\/predictions\/[^/]+$/.test(url.pathname)
  if (!hostAllowed || url.protocol !== 'https:' || url.port || url.username || url.password) {
    throw new Error('Replicate: URL inesperada')
  }
  return url.href
}

export async function generateVideo(opts: GenerateVideoOpts, fetchImpl: FetchImpl = fetch): Promise<{ path: string }> {
  const signal = AbortSignal.timeout(360_000)
  const model = REPLICATE_VIDEO_MODELS[opts.model ?? 'seedance-1-lite']
  const res = await request(fetchImpl, `https://api.replicate.com/v1/models/${model}/predictions`, 'Replicate', {
    signal,
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${opts.apiKey}`, prefer: 'wait' },
    body: JSON.stringify({ input: { prompt: opts.prompt } }),
  })
  const body = (await readJson<ReplicatePrediction | null>(res, MAX_PREDICTION_JSON)) ?? {}
  const output = await resolveReplicateOutput(body, opts.apiKey, fetchImpl, signal)
  if (typeof output !== 'string' || !output) throw new Error('Replicate: geração sem output')
  const bin = await request(fetchImpl, checkedReplicateUrl(output, true), 'Replicate download', { signal })
  const buf = await readResponseBytes(bin, MAX_VIDEO_BYTES)
  return { path: await saveArtifact(opts.outDir, 'mp4', buf) }
}

// Voz default (Rachel). voiceId, quando informado, já chega validado por regex na tool
// (queen/tools.ts) — é interpolado direto no path da URL, então nunca aceitar aqui sem
// essa validação upstream.
const DEFAULT_ELEVENLABS_VOICE_ID = '21m00Tcm4TlvDq8ikWAM'

export async function generateAudio(opts: GenerateAudioOpts, fetchImpl: FetchImpl = fetch): Promise<{ path: string }> {
  const voiceId = opts.voiceId ?? DEFAULT_ELEVENLABS_VOICE_ID
  if (!/^[A-Za-z0-9]{10,40}$/.test(voiceId)) throw new Error('ElevenLabs: voice_id inválido')
  const res = await request(fetchImpl, `https://api.elevenlabs.io/v1/text-to-speech/${voiceId}`, 'ElevenLabs', {
    signal: AbortSignal.timeout(120_000),
    method: 'POST',
    headers: { 'content-type': 'application/json', 'xi-api-key': opts.apiKey },
    body: JSON.stringify({ text: opts.text, model_id: 'eleven_multilingual_v2' }),
  })
  const buf = await readResponseBytes(res, MAX_AUDIO_BYTES)
  return { path: await saveArtifact(opts.outDir, 'mp3', buf) }
}
