import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, writeFileSync, appendFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { TailReader } from './tailReader'

let dir: string
let file: string

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'maestro-tail-'))
  file = join(dir, 'session.jsonl')
})
afterEach(() => { rmSync(dir, { recursive: true, force: true }) })

describe('TailReader', () => {
  it('lê do byte 0 no bind inicial', () => {
    writeFileSync(file, '{"a":1}\n{"a":2}\n')
    const r = new TailReader(file, 0)
    expect(r.read()).toEqual(['{"a":1}', '{"a":2}'])
    expect(r.offset).toBe(Buffer.byteLength('{"a":1}\n{"a":2}\n'))
  })

  it('leitura incremental: só devolve linhas novas na segunda chamada', () => {
    writeFileSync(file, '{"a":1}\n')
    const r = new TailReader(file, 0)
    expect(r.read()).toEqual(['{"a":1}'])
    appendFileSync(file, '{"a":2}\n')
    expect(r.read()).toEqual(['{"a":2}'])
    expect(r.read()).toEqual([])
  })

  it('linha parcial (sem \\n final) é retida entre reads', () => {
    writeFileSync(file, '{"a":1}\n{"partial":')
    const r = new TailReader(file, 0)
    expect(r.read()).toEqual(['{"a":1}'])
    appendFileSync(file, 'true}\n')
    expect(r.read()).toEqual(['{"partial":true}'])
  })

  it('truncamento/rotação (size < offset) reseta offset para 0 e sinaliza', () => {
    writeFileSync(file, '{"a":1}\n{"a":2}\n{"a":3}\n')
    const r = new TailReader(file, 0)
    r.read()
    expect(r.truncated).toBe(false)
    writeFileSync(file, '{"b":1}\n') // arquivo bem menor: truncado/rotacionado
    const lines = r.read()
    expect(r.truncated).toBe(true)
    expect(lines).toEqual(['{"b":1}'])
    expect(r.offset).toBe(Buffer.byteLength('{"b":1}\n'))
  })

  it('arquivo inexistente devolve [] silenciosamente', () => {
    const r = new TailReader(join(dir, 'nao-existe.jsonl'), 0)
    expect(r.read()).toEqual([])
  })

  it('sem conteúdo novo devolve []', () => {
    writeFileSync(file, '{"a":1}\n')
    const r = new TailReader(file, Buffer.byteLength('{"a":1}\n'))
    expect(r.read()).toEqual([])
  })
})
