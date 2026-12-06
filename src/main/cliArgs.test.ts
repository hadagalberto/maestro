import { describe, it, expect } from 'vitest'
import { readProjectArgs, userArgs } from './cliArgs'
import { resolve } from 'node:path'

describe('readProjectArgs', () => {
  const isDir = (p: string) => p === resolve('/cwd', '.') || p === resolve('/cwd', 'proj') || p === 'C:\\abs'
  it('sem args → null', () => {
    expect(readProjectArgs([], '/cwd', isDir)).toEqual({ path: null })
  })
  it('"." → cwd resolvido', () => {
    expect(readProjectArgs(['.'], '/cwd', isDir)).toEqual({ path: resolve('/cwd') })
  })
  it('pasta relativa existente → resolvida', () => {
    expect(readProjectArgs(['proj'], '/cwd', isDir)).toEqual({ path: resolve('/cwd', 'proj') })
  })
  it('ignora flags e pega a primeira pasta', () => {
    expect(readProjectArgs(['--foo', 'absent', 'proj', '.'], '/cwd', isDir)).toEqual({ path: resolve('/cwd', 'proj') })
  })
  it('reports the first supplied path when all project arguments are invalid', () => {
    expect(readProjectArgs(['--foo', 'missing', 'also-missing'], '/cwd', isDir)).toEqual({
      error: expect.stringMatching(/pasta de projeto .*missing.* deve existir/),
    })
  })
})

describe('userArgs', () => {
  it('empacotado corta argv[0] (exe)', () => {
    expect(userArgs(['C:\\app\\Maestro.exe', 'C:\\proj'], true)).toEqual(['C:\\proj'])
  })
  it('dev corta argv[0] (electron) e argv[1] (appDir)', () => {
    expect(userArgs(['electron', '.', 'C:\\proj'], false)).toEqual(['C:\\proj'])
  })
})
