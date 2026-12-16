import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('which', () => ({ default: { sync: vi.fn() } }))
import which from 'which'
import { resolveLauncher } from './resolveLauncher'

const whichSync = (which as unknown as { sync: ReturnType<typeof vi.fn> }).sync

beforeEach(() => whichSync.mockReset())

describe('resolveLauncher (win32)', () => {
  it('prefere o .cmd e roda via cmd.exe /c', () => {
    whichSync.mockReturnValue(['C:\\bin\\claude', 'C:\\bin\\claude.cmd'])
    const r = resolveLauncher('claude', ['--help'], 'win32', { ComSpec: 'C:\\Windows\\System32\\cmd.exe' })
    expect(r.file.toLowerCase()).toContain('cmd.exe')
    expect(r.args).toEqual(['/d', '/e:on', '/v:off', '/s', '/c', '""C:\\bin\\claude.cmd" --help"'])
    expect(r.windowsVerbatimArguments).toBe(true)
  })
  it('nunca escolhe o shim sem extensão', () => {
    whichSync.mockReturnValue(['C:\\bin\\claude'])
    const r = resolveLauncher('claude', [], 'win32', { ComSpec: 'cmd.exe' })
    expect(r.args.at(-1)).toBe('""C:\\bin\\claude.cmd""')
  })

  it('passes executable arguments directly and refuses command separators in batch argv', () => {
    whichSync.mockReturnValue(['C:\\Program Files\\tool.exe'])
    expect(resolveLauncher('tool', ['x & y'], 'win32', {})).toEqual({
      file: 'C:\\Program Files\\tool.exe', args: ['x & y'],
    })
    whichSync.mockReturnValue(['C:\\Program Files\\tool.cmd'])
    expect(() => resolveLauncher('tool', ['line one\nline two'], 'win32', {})).toThrow(/line breaks/)
  })
})

describe('resolveLauncher (posix)', () => {
  it('roda via login shell -lc', () => {
    const r = resolveLauncher('claude', ['x'], 'linux', { SHELL: '/bin/zsh' })
    expect(r.file).toBe('/bin/zsh')
    expect(r.args).toEqual(['-lc', 'exec claude x'])
  })

  it('keeps arguments with spaces, metacharacters, quotes and empty values as separate words', () => {
    const r = resolveLauncher('/fixture path/tool', ['a & b', "it's", ''], 'linux', {})
    // POSIX single-quoted words preserve literal characters and concatenated fragments form one word.
    expect(r.args).toEqual(['-lc', "exec '/fixture path/tool' 'a & b' 'it'\\''s' ''"])
  })
})
