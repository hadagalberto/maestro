#!/usr/bin/env node
'use strict'
const { spawn, spawnSync } = require('node:child_process')
const { readFileSync, statSync } = require('node:fs')
const path = require('node:path')
const { readProjectArgs } = require('./project-args.cjs')

const appDir = path.join(__dirname, '..')

function fail(message) {
  console.error(`maestro: ${message}`)
  process.exitCode = 1
}

function electronExecutable() {
  const override = process.env.ELECTRON_OVERRIDE_DIST_PATH
  const packageDir = path.dirname(require.resolve('electron/package.json'))
  const installedPath = () => {
    const marker = path.join(packageDir, 'path.txt')
    const name = statSync(marker, { throwIfNoEntry: false })?.isFile() ? readFileSync(marker, 'utf8').trim() : ''
    const binary = override ? path.join(override, name || 'electron') : name && path.join(packageDir, 'dist', name)
    return binary && statSync(binary, { throwIfNoEntry: false })?.isFile() ? binary : null
  }
  const installed = installedPath()
  if (installed || override) return installed

  // Electron 42 downloads on first use. Run its installer with bounded time and output.
  const install = spawnSync(process.execPath, [path.join(packageDir, 'install.js')], {
    timeout: 120_000, stdio: 'ignore', windowsHide: true,
  })
  return install.status === 0 ? installedPath() : null
}

function findElectron() {
  try {
    return electronExecutable()
  } catch {
    return null
  }
}

function main(args, cwd) {
  const project = readProjectArgs(args, cwd)
  if ('error' in project) return fail(project.error)

  if (!statSync(path.join(appDir, 'out/main/index.js'), { throwIfNoEntry: false })?.isFile()) {
    return fail('Build ausente. Execute npm run build na pasta do Maestro.')
  }

  const executable = findElectron()
  if (!executable) {
    return fail('Electron ausente. Execute npm ci e npx --no-install install-electron na pasta do Maestro.')
  }

  // The app owns its lifetime after spawn. The launcher only waits for startup.
  const child = spawn(executable, [appDir, ...args], { cwd, detached: true, stdio: 'ignore' })
  const startup = setTimeout(() => {
    child.kill()
    child.unref()
    fail('Tempo esgotado ao iniciar o Electron.')
  }, 5_000)
  child.once('spawn', () => {
    clearTimeout(startup)
    child.unref()
  })
  child.once('error', (error) => {
    clearTimeout(startup)
    fail(`Não foi possível iniciar o Electron (${error.code ?? 'erro de execução'}).`)
  })
}

try { main(process.argv.slice(2), process.cwd()) }
catch { fail('Não foi possível acessar os arquivos do Maestro. Verifique a instalação e as permissões.') }
