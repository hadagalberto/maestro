import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, rmSync, existsSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ScrollbackStore } from './scrollbackStore'

let dir: string
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'maestro-sb-')) })
afterEach(() => { rmSync(dir, { recursive: true, force: true }) })

describe('ScrollbackStore', () => {
  it('save/load round-trip', () => {
    const s = new ScrollbackStore(dir)
    s.save('pane-1', 'olá \x1b[31mmundo\x1b[0m')
    expect(s.load('pane-1')).toBe('olá \x1b[31mmundo\x1b[0m')
  })
  it('load de pane inexistente → null', () => {
    expect(new ScrollbackStore(dir).load('nope')).toBeNull()
  })
  it('tail-cap de maxChars (mantém o fim do buffer)', () => {
    const s = new ScrollbackStore(dir, 10)
    s.save('p1', 'abcdefghijKLMNOPQRST')
    expect(s.load('p1')).toBe('KLMNOPQRST')
  })
  it('delete remove o arquivo', () => {
    const s = new ScrollbackStore(dir)
    s.save('p1', 'x')
    s.delete('p1')
    expect(s.load('p1')).toBeNull()
  })
  it('prune mantém só keepIds', () => {
    const s = new ScrollbackStore(dir)
    s.save('keep', 'a'); s.save('drop1', 'b'); s.save('drop2', 'c')
    s.prune(['keep'])
    expect(readdirSync(dir)).toEqual(['keep.txt'])
  })
  it('prune com diretório ausente é no-op', () => {
    const s = new ScrollbackStore(join(dir, 'nao-existe'))
    expect(() => s.prune(['a'])).not.toThrow()
  })
  it('id inválido é no-op silencioso (path traversal, vazio, longo demais)', () => {
    const s = new ScrollbackStore(dir)
    for (const bad of ['../x', '..', '', 'a'.repeat(65), 'a/b', 'a\\b', 'a.b']) {
      s.save(bad, 'data')
      expect(s.load(bad)).toBeNull()
      s.delete(bad)
    }
    expect(existsSync(dir) ? readdirSync(dir) : []).toEqual([])
  })
})
