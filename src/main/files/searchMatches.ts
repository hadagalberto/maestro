import { Worker } from 'node:worker_threads'
import type { SearchFileResult } from '@shared/files'

type Matches = SearchFileResult['matches']

export function matchLines(content: string, pattern: RegExp): Matches {
  const matches: Matches = []
  let start = 0
  let line = 1
  while (start <= content.length && matches.length < 200) {
    const newline = content.indexOf('\n', start)
    const text = content.slice(start, newline < 0 ? undefined : newline)
    if (pattern.test(text)) matches.push({ line, text })
    if (newline === -1) break
    start = newline + 1
    line++
  }
  return matches
}

// The script is fixed. Regex source and file contents cross the worker boundary as data.
const MATCHER_SCRIPT = [
  "const { parentPort, workerData } = require('node:worker_threads')",
  'const pattern = new RegExp(workerData.source, workerData.flags)',
  'const matchLines = ' + matchLines.toString(),
  "parentPort.on('message', (content) => parentPort.postMessage(matchLines(content, pattern)))",
].join('\n')

export class RegexMatcher {
  private readonly worker: Worker
  private failure: Error | undefined

  constructor(pattern: RegExp, private signal: AbortSignal) {
    this.worker = new Worker(MATCHER_SCRIPT, {
      eval: true, workerData: { source: pattern.source, flags: pattern.flags },
      resourceLimits: { maxOldGenerationSizeMb: 48, maxYoungGenerationSizeMb: 8 },
    })
    this.worker.on('error', (error) => { this.failure = error })
    this.worker.on('exit', (code) => { this.failure ??= new Error('busca encerrada (' + code + ')') })
  }

  match(content: string): Promise<Matches> {
    if (this.failure || this.signal.aborted) return Promise.reject(this.failure ?? this.signal.reason)
    return new Promise((resolve, reject) => {
      const cleanup = () => {
        this.worker.off('message', onMessage)
        this.worker.off('exit', onExit)
        this.signal.removeEventListener('abort', onAbort)
      }
      const onMessage = (matches: Matches) => { cleanup(); resolve(matches) }
      const onExit = () => { cleanup(); reject(this.failure) }
      const onAbort = () => { cleanup(); reject(this.signal.reason) }
      this.worker.once('message', onMessage)
      this.worker.once('exit', onExit)
      this.signal.addEventListener('abort', onAbort, { once: true })
      this.worker.postMessage(content)
    })
  }

  async close(): Promise<void> { await this.worker.terminate() }
}
