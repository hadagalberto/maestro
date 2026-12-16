export function directoryExists(path: string): boolean
export function readProjectArgs(args: readonly string[], cwd: string, isDirectory?: (path: string) => boolean):
  { path: string | null } | { error: string }
