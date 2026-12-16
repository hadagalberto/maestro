export function ipcErrorMessage(error: unknown, fallback: string): string {
  const message = error instanceof Error ? error.message : typeof error === 'string' ? error : ''
  return message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '').trim() || fallback
}
