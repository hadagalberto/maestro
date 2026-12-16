import { constants } from 'node:fs'
import { open } from 'node:fs/promises'

export async function readBoundedFile(path: string, maxBytes: number): Promise<Buffer> {
  const file = await open(path, constants.O_RDONLY | (constants.O_NONBLOCK ?? 0))
  try {
    const stat = await file.stat()
    if (!stat.isFile()) throw new Error('não é um arquivo regular')
    if (stat.size > maxBytes) throw new Error('arquivo excede o limite de tamanho')
    const chunks: Buffer[] = []
    let size = 0
    let capacity = Math.min(stat.size + 1, 64 * 1024)
    while (size <= maxBytes) {
      const data = Buffer.allocUnsafe(Math.min(capacity, maxBytes + 1 - size))
      const { bytesRead } = await file.read(data, 0, data.length, size)
      if (!bytesRead) return Buffer.concat(chunks, size)
      size += bytesRead
      chunks.push(data.subarray(0, bytesRead))
      capacity = 64 * 1024
    }
    throw new Error('arquivo excede o limite de tamanho')
  } finally { await file.close() }
}
