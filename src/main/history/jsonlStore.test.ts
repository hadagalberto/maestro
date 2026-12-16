import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, rmSync, readFileSync, writeFileSync, appendFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { JsonlStore } from './jsonlStore'

interface Row { id: string; n: number }

let dir: string
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'maestro-jsonl-')) })
afterEach(() => { rmSync(dir, { recursive: true, force: true }) })

describe('JsonlStore', () => {
  it('append + all() round-trip, ordem de inserção', () => {
    const s = new JsonlStore<Row>(join(dir, 'x.jsonl'), 100)
    s.append({ id: 'a', n: 1 })
    s.append({ id: 'b', n: 2 })
    expect(s.all()).toEqual([{ id: 'a', n: 1 }, { id: 'b', n: 2 }])
  })

  it('persiste no arquivo — nova instância relê o que foi gravado', () => {
    const file = join(dir, 'x.jsonl')
    const s1 = new JsonlStore<Row>(file, 100)
    s1.append({ id: 'a', n: 1 })
    s1.append({ id: 'b', n: 2 })
    const s2 = new JsonlStore<Row>(file, 100)
    expect(s2.all()).toEqual([{ id: 'a', n: 1 }, { id: 'b', n: 2 }])
  })

  it('cap: mantém só as N mais recentes em memória', () => {
    const s = new JsonlStore<Row>(join(dir, 'x.jsonl'), 3)
    for (let i = 0; i < 10; i++) s.append({ id: `r${i}`, n: i })
    expect(s.all().map((r) => r.id)).toEqual(['r7', 'r8', 'r9'])
  })

  it('parsing tolerante: linha corrompida no meio do arquivo é pulada, não quebra o boot', () => {
    const file = join(dir, 'x.jsonl')
    writeFileSync(file, '{"id":"a","n":1}\nnao-é-json\n{"id":"b","n":2}\n\n', 'utf8')
    const s = new JsonlStore<Row>(file, 100)
    expect(s.all()).toEqual([{ id: 'a', n: 1 }, { id: 'b', n: 2 }])
  })

  it('arquivo ausente → all() vazio, sem lançar', () => {
    const s = new JsonlStore<Row>(join(dir, 'nao-existe.jsonl'), 100)
    expect(s.all()).toEqual([])
  })

  it('compacta o arquivo em disco quando appends excedem cap*factor (linhas velhas somem do arquivo)', () => {
    const file = join(dir, 'x.jsonl')
    const s = new JsonlStore<Row>(file, 4) // COMPACT_FACTOR=1.5 → compacta no 7º append (7 > 4*1.5)
    for (let i = 0; i < 7; i++) s.append({ id: `r${i}`, n: i })
    // logo após a compactação o arquivo em disco tem exatamente `cap` linhas (as mais recentes)
    const onDisk = readFileSync(file, 'utf8').trim().split('\n').filter(Boolean)
    expect(onDisk.length).toBe(4)
    expect(s.all().map((r) => r.id)).toEqual(['r3', 'r4', 'r5', 'r6'])
    // appends seguintes voltam a crescer o arquivo linearmente até a próxima compactação
    s.append({ id: 'r7', n: 7 })
    const onDisk2 = readFileSync(file, 'utf8').trim().split('\n').filter(Boolean)
    expect(onDisk2.length).toBe(5)
  })

  it('sobrevive a um append manual malformado no arquivo entre boots (crash no meio do write)', () => {
    const file = join(dir, 'x.jsonl')
    const s1 = new JsonlStore<Row>(file, 100)
    s1.append({ id: 'a', n: 1 })
    appendFileSync(file, '{"id":"trunc' /* sem fechar, simula crash no meio do write */, 'utf8')
    const s2 = new JsonlStore<Row>(file, 100)
    expect(s2.all()).toEqual([{ id: 'a', n: 1 }])
  })

  it.each([
    { tail: '{"id":"truncated', expected: [{ id: 'a', n: 1 }, { id: 'c', n: 3 }] },
    { tail: '{"id":"b","n":2}', expected: [{ id: 'a', n: 1 }, { id: 'b', n: 2 }, { id: 'c', n: 3 }] },
  ])('preserva o primeiro append após uma linha sem quebra final: $tail', ({ tail, expected }) => {
    const file = join(dir, 'recovered.jsonl')
    writeFileSync(file, '{"id":"a","n":1}\n' + tail, 'utf8')

    new JsonlStore<Row>(file, 100).append({ id: 'c', n: 3 })

    // Each JSON value needs its own line. A partial line is ignored, while a
    // complete value is valid even if the file originally ended without LF.
    // https://jsonlines.org/
    expect(new JsonlStore<Row>(file, 100).all()).toEqual(expected)
  })
})
