import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createLlmClassifyRunner } from './llmClassifyRunner'
import type { ProfileEntry } from '@shared/types'

const node = process.execPath

describe('createLlmClassifyRunner', () => {
  it('roda o comando do perfil com o template de args, devolve stdout', async () => {
    const profile: ProfileEntry = {
      command: node,
      args: ['-e', "process.stdout.write(process.argv[1])"],
      discuss: { argsTemplate: ['{{prompt}}'] },
    }
    const runner = createLlmClassifyRunner(profile, process.cwd())
    const out = await runner.run('ola classificador', { timeoutMs: 5000 })
    expect(out).toBe('ola classificador')
  })

  // `node -e` interpreta '-p' subsequente como sua PRÓPRIA flag (print), não como um argv
  // do script — por isso este caso usa um arquivo .js real (a flag -p do fallback vira só
  // um argv comum para um script executado por caminho, igual um CLI real receberia).
  describe('com script real (evita -p colidir com a flag do próprio node -e)', () => {
    let dir: string
    let script: string
    beforeAll(() => {
      dir = mkdtempSync(join(tmpdir(), 'maestro-llm-runner-'))
      script = join(dir, 'echo-flag.js')
      writeFileSync(script, "process.stdout.write('flag:' + process.argv.includes('-p'))")
    })
    afterAll(() => rmSync(dir, { recursive: true, force: true }))

    it('sem discuss.argsTemplate cai no fallback -p {{prompt}}', async () => {
      const profile: ProfileEntry = { command: node, args: [script] }
      const runner = createLlmClassifyRunner(profile, process.cwd())
      const out = await runner.run('x', { timeoutMs: 5000 })
      expect(out).toBe('flag:true')
    })
  })

  it('exit code != 0 vira erro (nunca stdout vazio silencioso)', async () => {
    const profile: ProfileEntry = {
      command: node,
      args: ['-e', 'process.exit(1)'],
      discuss: { argsTemplate: ['{{prompt}}'] },
    }
    const runner = createLlmClassifyRunner(profile, process.cwd())
    await expect(runner.run('x', { timeoutMs: 5000 })).rejects.toThrow(/exit 1/)
  })

  it('timeout do processo vira erro com "timeout" no motivo', async () => {
    const profile: ProfileEntry = {
      command: node,
      args: ['-e', 'setTimeout(() => {}, 60000)'],
      discuss: { argsTemplate: ['{{prompt}}'] },
    }
    const runner = createLlmClassifyRunner(profile, process.cwd())
    await expect(runner.run('x', { timeoutMs: 300 })).rejects.toThrow(/timeout/)
  })
})
