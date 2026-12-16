import which from 'which'
import { createRequire } from 'node:module'

export interface Launcher { file: string; args: string[]; windowsVerbatimArguments?: boolean }

// Use the batch escaping from the pinned cross-spawn release for both spawn backends.
const batchEscape = createRequire(import.meta.url)('cross-spawn/lib/util/escape.js') as {
  batchCommand: (value: string) => string
  batchArgument: (value: string) => string
}

export function resolveLauncher(
  command: string,
  args: string[] = [],
  platform: NodeJS.Platform = process.platform,
  env: NodeJS.ProcessEnv = process.env,
): Launcher {
  if (platform === 'win32') {
    const found = (which.sync(command, { all: true, nothrow: true }) as string[] | null) ?? []
    const shim = found.find((p) => !/\.[^/\\]+$/.test(p))
    const batch = found.find((p) => /\.(cmd|bat)$/i.test(p))
    const exe = found.find((p) => /\.(exe|com)$/i.test(p))
    if (exe && !batch) return { file: exe, args }
    const cmd = batch ?? (shim ? `${shim}.cmd` : /\.(cmd|bat)$/i.test(command) ? command : `${command}.cmd`)
    const comspec = env.ComSpec ?? 'cmd.exe'
    if (/["\0]/.test(cmd) || args.some((arg) => arg.includes('\0'))) throw new Error('argumento inválido para cmd.exe')
    const line = [batchEscape.batchCommand(cmd), ...args.map((arg) =>
      /^[a-zA-Z0-9_./:=+-]+$/.test(arg) ? arg : batchEscape.batchArgument(arg))].join(' ')
    return { file: comspec, args: ['/d', '/e:on', '/v:off', '/s', '/c', `"${line}"`], windowsVerbatimArguments: true }
  }
  const shell = env.SHELL ?? '/bin/bash'
  // POSIX shell single quotes preserve every character except the quote itself.
  const quote = (arg: string) => /^[a-zA-Z0-9_./:=+-]+$/.test(arg) ? arg : `'${arg.replace(/'/g, "'\\''")}'`
  const line = ['exec', quote(command), ...args.map(quote)].join(' ')
  return { file: shell, args: ['-lc', line] }
}
