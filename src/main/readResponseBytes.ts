export async function readResponseBytes(response: Response, maxBytes: number): Promise<Buffer> {
  if (!response.body) return Buffer.alloc(0)
  const length = Number(response.headers.get('content-length'))
  if (length > maxBytes) {
    await response.body.cancel()
    throw new Error('resposta excede o limite de tamanho')
  }
  const reader = response.body.getReader()
  let bytes = Buffer.allocUnsafe(0)
  let size = 0
  try {
    while (true) {
      const { value, done } = await reader.read()
      if (done) return bytes.subarray(0, size)
      const total = size + value.byteLength
      if (total > maxBytes) throw new Error('resposta excede o limite de tamanho')
      if (total > bytes.length) {
        const bigger = Buffer.allocUnsafe(Math.min(maxBytes, Math.max(64 * 1024, bytes.length * 2, total)))
        bytes.copy(bigger, 0, 0, size)
        bytes = bigger
      }
      bytes.set(value, size)
      size = total
    }
  } finally {
    void reader.cancel().catch(() => {})
    reader.releaseLock()
  }
}
