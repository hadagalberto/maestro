import { realpath } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { isUnder } from '../trust'
import { readBoundedFile } from '../files/readBoundedFile'
import { readResponseBytes } from '../readResponseBytes'

export const MAX_INDEX_BYTES = 4 * 1024 * 1024
export const MAX_FILE_BYTES = 512 * 1024

export async function fetchRegistryBytes(
  rawUrl: string, maxBytes: number, fetchImpl: (url: string, options: RequestInit) => Promise<Response>,
  localBase?: string, signal = AbortSignal.timeout(10_000),
): Promise<Buffer> {
  const url = new URL(rawUrl)
  if (url.protocol === 'file:' && localBase) {
    const [root, file] = await Promise.all([realpath(fileURLToPath(localBase)), realpath(fileURLToPath(url))])
    if (!isUnder(file, root)) throw new Error('arquivo fora da fonte do catálogo')
    return readBoundedFile(file, maxBytes)
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('protocolo inválido para o catálogo')
  const response = await fetchImpl(url.href, { signal, redirect: 'error' })
  if (!response.ok) {
    await response.body?.cancel()
    throw new Error(`HTTP ${response.status} ao buscar o catálogo`)
  }
  return readResponseBytes(response, maxBytes)
}
