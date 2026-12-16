'use strict'

const { statSync } = require('node:fs')
const { resolve } = require('node:path')

function directoryExists(path) {
  try { return statSync(path).isDirectory() } catch { return false }
}

function readProjectArgs(args, cwd, isDirectory = directoryExists) {
  let firstPath
  for (const arg of args) {
    if (!arg || arg.startsWith('-')) continue
    const path = resolve(cwd, arg)
    if (isDirectory(path)) return { path }
    firstPath ??= path
  }
  return firstPath
    ? { error: `A pasta de projeto ${JSON.stringify(firstPath)} deve existir. Informe uma pasta acessível.` }
    : { path: null }
}

module.exports = { readProjectArgs, directoryExists }
