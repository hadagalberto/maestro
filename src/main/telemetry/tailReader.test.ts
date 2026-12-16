import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, writeFileSync, appendFileSync, renameSync, rmSync } from 'node:fs'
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

  it('preserva um caractere UTF-8 gravado em duas partes e aceita CRLF', () => {
    // U+00E9 é C3 A9 em UTF-8. A primeira leitura termina no byte inicial.
    const prefix = Buffer.from('{"label":"', 'ascii')
    writeFileSync(file, Buffer.concat([prefix, Buffer.from([0xc3])]))
    const r = new TailReader(file)
    expect(r.read()).toEqual([])
    expect(r.offset).toBe(prefix.length + 1)

    appendFileSync(file, Buffer.from([0xa9, 0x22, 0x7d, 0x0d, 0x0a]))
    expect(r.read()).toEqual(['{"label":"é"}'])
    expect(r.read()).toEqual([])
  })

  it('descarta a linha parcial e os bytes pendentes ao truncar um arquivo', () => {
    const oldPrefix = Buffer.from('{"discarded":"', 'ascii')
    writeFileSync(file, Buffer.concat([oldPrefix, Buffer.from([0xc3])]))
    const r = new TailReader(file)
    expect(r.read()).toEqual([])

    // O arquivo novo contém um registro ASCII completo e independente do anterior.
    writeFileSync(file, '{"ok":1}\n')
    expect(r.read()).toEqual(['{"ok":1}'])
    expect(r.truncated).toBe(true)
  })

  it('arquivo inexistente devolve [] silenciosamente', () => {
    const r = new TailReader(join(dir, 'nao-existe.jsonl'), 0)
    expect(r.read()).toEqual([])
  })

  it('relê uma rotação mesmo se o arquivo substituto for maior', () => {
    writeFileSync(file, '{"a":1}\n')
    const r = new TailReader(file)
    expect(r.read()).toEqual(['{"a":1}'])
    renameSync(file, join(dir, 'previous.jsonl'))
    writeFileSync(file, '{"replacement":true}\n')
    // A troca do arquivo invalida o offset, independentemente do tamanho novo.
    expect(r.read()).toEqual(['{"replacement":true}'])
    expect(r.truncated).toBe(true)
  })

  it('limita o trabalho por leitura e recupera o próximo registro após uma linha enorme', () => {
    const mib = 1024 * 1024
    const prefix = '{"first":true}\n'
    writeFileSync(file, prefix + 'x'.repeat(9 * mib) + '\n{"last":true}\n')
    const r = new TailReader(file)
    // A primeira chamada lê no máximo 1 MiB. A linha de 9 MiB excede o limite
    // de 8 MiB, mas seus bytes não devem ocultar o próximo registro completo.
    expect(r.read()).toEqual(['{"first":true}'])
    expect(r.offset).toBe(mib)
    for (let call = 0; call < 8; call++) expect(r.read()).toEqual([])
    expect(r.read()).toEqual(['{"last":true}'])
  })

  it('sem conteúdo novo devolve []', () => {
    writeFileSync(file, '{"a":1}\n')
    const r = new TailReader(file, Buffer.byteLength('{"a":1}\n'))
    expect(r.read()).toEqual([])
  })
})
