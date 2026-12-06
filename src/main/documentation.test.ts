import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { loadMaestroConfig } from './maestroConfig'

const repository = new URL('../../', import.meta.url)
const read = (path: string) => readFileSync(new URL(path, repository), 'utf8')
const readme = read('README.md')
const examples = /^```sh\r?\n([\s\S]+?)\r?\n```/m.exec(readme)![1].split(/\r?\n/)
const documented = [
  { command: 'maestro', args: [] },
  { command: 'maestro .', args: ['.'] },
  { command: 'maestro "pasta do projeto"', args: ['pasta do projeto'] },
]
const options = { encoding: 'utf8', timeout: 5_000, maxBuffer: 8_192, windowsHide: true } as const

describe('README launcher examples', () => {
  let fixture: string
  let cwd: string
  let electron: string
  let preload: string

  beforeEach(({ onTestFinished }) => {
    fixture = mkdtempSync(join(tmpdir(), 'maestro-docs-'))
    onTestFinished(() => rmSync(fixture, { recursive: true, force: true }))
    cwd = join(fixture, 'workspace')
    electron = join(fixture, 'node_modules', 'electron')
    preload = join(fixture, 'mock-spawn.cjs')
    mkdirSync(join(cwd, 'pasta do projeto'), { recursive: true })
    mkdirSync(join(electron, 'dist'), { recursive: true })
    mkdirSync(join(fixture, 'bin'))
    mkdirSync(join(fixture, 'out', 'main'), { recursive: true })
    for (const name of ['maestro.js', 'project-args.cjs']) {
      copyFileSync(new URL(`bin/${name}`, repository), join(fixture, 'bin', name))
    }
    writeFileSync(join(fixture, 'out', 'main', 'index.js'), '')
    writeFileSync(join(cwd, 'file.txt'), 'synthetic regular file')
    writeFileSync(join(electron, 'package.json'), '{"name":"electron"}')
    writeFileSync(join(electron, 'path.txt'), 'fixture-electron')
    writeFileSync(join(electron, 'dist', 'fixture-electron'), 'inert fixture')
    // The installer fixture models a binary setup failure. It cannot contact the network.
    writeFileSync(join(electron, 'install.js'), 'process.exitCode = 1')
    writeFileSync(preload, `
      const { EventEmitter } = require('node:events')
      require('node:child_process').spawn = (exe, args, options) => {
        const child = new EventEmitter()
        child.unref = () => {}
        process.nextTick(() => {
          if (process.env.FIXTURE_SPAWN_ERROR) {
            child.emit('error', Object.assign(new Error('fixture error'), { code: 'EACCES' }))
          } else {
            console.log(JSON.stringify({ exe, args, options }))
            child.emit('spawn')
          }
        })
        return child
      }
    `)
  })

  function launch(args: string[], extraEnv?: Record<string, string>, workingDir = cwd) {
    const entry = relative(workingDir, join(fixture, 'bin', 'maestro.js'))
    return spawnSync(process.execPath, ['--require', preload, entry, ...args], {
      ...options, cwd: workingDir, env: { SystemRoot: process.env.SystemRoot, ...extraEnv },
    })
  }

  it('runs node bin/maestro.js from the documented source checkout', () => {
    expect(readme).toContain('`node bin/maestro.js`')
    const result = launch([], undefined, fixture)
    expect(result.status).toBe(0)
    expect(result.stderr).toBe('')
    expect(JSON.parse(result.stdout)).toMatchObject({ args: [fixture], options: { cwd: fixture } })
  })

  it('runs every documented launch form and forwards arguments to a detached app', () => {
    expect(examples).toEqual(documented.map(({ command }) => command))
    for (const { args } of documented) {
      const result = launch(args)
      expect(result.error).toBeUndefined()
      expect(result.stderr).toBe('')
      expect(result.status).toBe(0)
      // The launcher passes the app directory first. Electron treats the remaining words as app arguments.
      expect(JSON.parse(result.stdout)).toEqual({
        exe: join(electron, 'dist', 'fixture-electron'),
        args: [fixture, ...args],
        options: { cwd, detached: true, stdio: 'ignore' },
      })
    }
  })

  it.each(['missing-project', 'file.txt'])('fails without a stack or a spawn for %s', (project) => {
    const result = launch([project])
    expect(result.status).toBe(1)
    expect(result.stdout).toBe('')
    expect(result.stderr.trim()).toMatch(/^maestro: A pasta de projeto .+ deve existir\. Informe uma pasta acessível\.$/)
    expect(result.stderr).toContain(project)
  })

  it('explains how to build before launching a source checkout', () => {
    rmSync(join(fixture, 'out', 'main', 'index.js'))
    const result = launch([])
    expect(result.status).toBe(1)
    expect(result.stdout).toBe('')
    expect(result.stderr.trim()).toBe('maestro: Build ausente. Execute npm run build na pasta do Maestro.')
  })

  it('reports a failed binary installation without a stack trace', () => {
    rmSync(join(electron, 'dist', 'fixture-electron'))
    const result = launch([])
    expect(result.status).toBe(1)
    expect(result.stdout).toBe('')
    expect(result.stderr.trim()).toBe('maestro: Electron ausente. Execute npm ci e npx --no-install install-electron na pasta do Maestro.')
  })

  it('can launch after the local Electron installer makes the binary available', () => {
    rmSync(join(electron, 'dist', 'fixture-electron'))
    writeFileSync(join(electron, 'install.js'), `
      require('node:fs').writeFileSync(require('node:path').join(__dirname, 'dist', 'fixture-electron'), 'inert')
    `)
    const result = launch(['--fixture-flag', 'not-a-project', '.'])
    expect(result.status).toBe(0)
    expect(result.stderr).toBe('')
    expect(JSON.parse(result.stdout)).toMatchObject({ args: [fixture, '--fixture-flag', 'not-a-project', '.'] })
  })

  it('reports an asynchronous spawn error as a single diagnostic', () => {
    const result = launch([], { FIXTURE_SPAWN_ERROR: '1' })
    expect(result.status).toBe(1)
    expect(result.stdout).toBe('')
    expect(result.stderr.trim()).toBe('maestro: Não foi possível iniciar o Electron (EACCES).')
  })

  it('ships the installed launcher and checks its argument and exit behaviour on Windows', () => {
    const shim = read('build/maestro.cmd')
    const installer = read('build/installer.nsh')
    expect(installer).toMatch(/SetOutPath "\$INSTDIR\\bin"\s+File "\$\{BUILD_RESOURCES_DIR\}\\maestro\.cmd"/)
    expect(installer).toContain('EnVar::AddValue "Path" "$INSTDIR\\bin"')
    expect(installer).toContain('EnVar::DeleteValue "Path" "$INSTDIR\\bin"')
    const launchLine = 'start "" "%~dp0..\\Maestro.exe" %*'
    expect(shim).toContain(launchLine)
    if (process.platform !== 'win32') return

    // Execute the shipped batch control flow. Substitute only the GUI launch with an argument echo.
    const install = join(fixture, 'installed app')
    const bin = join(install, 'bin')
    mkdirSync(bin, { recursive: true })
    writeFileSync(join(bin, 'maestro.cmd'), shim.replace(launchLine, 'echo=[%*]'))
    writeFileSync(join(install, 'Maestro.exe'), 'inert fixture')
    const terminal = process.env.ComSpec ?? 'cmd.exe'
    const run = (command: string) => spawnSync(terminal, ['/d', '/s', '/c', command], {
      ...options, cwd, windowsVerbatimArguments: true,
      env: { SystemRoot: process.env.SystemRoot, Path: bin, PATHEXT: '.EXE;.BAT;.CMD' },
    })
    for (const command of [...examples, 'maestro --flag "" missing "pasta do projeto"']) {
      const result = run(command)
      expect(result.status, result.stderr).toBe(0)
      expect(result.stdout.trim()).toBe(`[${command.slice('maestro'.length).trim()}]`)
      expect(result.stderr).toBe('')
    }
    // cmd's trailing directory separator rejects both ordinary files and wildcard patterns.
    for (const argument of ['missing-project', 'file.txt', 'pasta*']) {
      const result = run(`maestro ${argument}`)
      expect(result.status, argument).toBe(1)
      expect(result.stdout).toBe('')
      expect(result.stderr.trim()).toBe(`maestro: A pasta de projeto "${argument}" deve existir. Informe uma pasta existente.`)
    }
    rmSync(join(install, 'Maestro.exe'))
    const result = run('maestro .')
    expect(result.status).toBe(1)
    expect(result.stderr.trim()).toBe('maestro: Maestro.exe ausente. Reinstale o Maestro.')
  })
})

describe('README maestro.yml example', () => {
  const example = /^```yaml\r?\n([\s\S]+?)\r?\n```/m.exec(readme)![1]
  let path: string

  beforeEach(({ onTestFinished }) => {
    const fixture = mkdtempSync(join(tmpdir(), 'maestro-yaml-doc-'))
    onTestFinished(() => rmSync(fixture, { recursive: true, force: true }))
    path = join(fixture, 'maestro.yml')
  })

  it('loads the documented defaults and CLI mappings through the workspace loader', async () => {
    writeFileSync(path, example)
    // Each profile maps to the binary named in the example. Only Claude opts into auto-start.
    expect(await loadMaestroConfig(path)).toEqual({
      ok: true,
      defaultProfile: 'claude',
      profiles: {
        claude: { command: 'claude', args: [], autoStart: true },
        codex: { command: 'codex', args: [], autoStart: false },
        antigravity: { command: 'agy', args: [], autoStart: false },
      },
    })
  })

  it('reports a schema problem at the exact profile field when the command is not text', async () => {
    writeFileSync(path, example.replace('command: codex', 'command: 42'))
    expect(await loadMaestroConfig(path)).toMatchObject({
      ok: false, problems: [{ kind: 'schema', path: 'profiles.codex.command' }],
    })
  })

  it('enforces the workspace YAML byte limit through the real file reader', async () => {
    const valid = example + '\n#'
    const limit = 1024 * 1024
    const atLimit = valid + ' '.repeat(limit - Buffer.byteLength(valid))
    writeFileSync(path, atLimit)
    expect(await loadMaestroConfig(path)).toMatchObject({ ok: true, defaultProfile: 'claude' })
    writeFileSync(path, atLimit + ' ')
    expect(await loadMaestroConfig(path)).toEqual({
      ok: false, problems: [{ kind: 'syntax', line: 1, col: 1, message: 'arquivo excede o limite de tamanho' }],
    })
  })
})
