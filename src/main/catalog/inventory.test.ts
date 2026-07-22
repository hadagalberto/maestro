import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  readMcps, readHooks, readRules, readTools, readPlugins, readInventory,
  parseCodexMcpServerNames, parseClaudeHooks, parseCodexHooks,
  parseClaudePermissions, parseCodexPermissions,
} from './inventory'

let root: string
beforeEach(() => { root = mkdtempSync(join(tmpdir(), 'maestro-inventory-')) })
afterEach(() => { rmSync(root, { recursive: true, force: true }) })

function writeJson(path: string, data: unknown): void {
  mkdirSync(join(path, '..'), { recursive: true })
  writeFileSync(path, JSON.stringify(data))
}

describe('parsers puros', () => {
  it('parseCodexMcpServerNames extrai nomes de [mcp_servers.<nome>]', () => {
    const toml = '[other]\nfoo = 1\n[mcp_servers.brave]\ncommand = "npx"\n[mcp_servers.github]\ncommand = "gh"\n'
    expect(parseCodexMcpServerNames(toml)).toEqual(['brave', 'github'])
  })
  it('parseCodexMcpServerNames tolerante a toml vazio/sem seção', () => {
    expect(parseCodexMcpServerNames('')).toEqual([])
    expect(parseCodexMcpServerNames('[other]\nx=1\n')).toEqual([])
  })

  it('parseClaudeHooks extrai event/command/timeoutMs de hooks aninhados', () => {
    const hooks = {
      PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: 'echo hi', timeout: 30 }] }],
      Stop: [{ hooks: [{ type: 'command', command: 'notify' }] }],
    }
    expect(parseClaudeHooks(hooks)).toEqual([
      { event: 'PreToolUse', command: 'echo hi', timeoutMs: 30000 },
      { event: 'Stop', command: 'notify', timeoutMs: undefined },
    ])
  })
  it('parseClaudeHooks tolerante a shape inesperado', () => {
    expect(parseClaudeHooks(null)).toEqual([])
    expect(parseClaudeHooks({ Foo: 'not-an-array' })).toEqual([])
    expect(parseClaudeHooks({ Foo: [{ hooks: [{ type: 'other', command: 'x' }] }] })).toEqual([])
  })

  it('parseCodexHooks lê pares event = "command" dentro de [hooks]', () => {
    const toml = '[hooks]\nPreToolUse = "run.sh"\nStop = "notify.sh"\n[other]\nfoo=1\n'
    expect(parseCodexHooks(toml)).toEqual([
      { event: 'PreToolUse', command: 'run.sh' },
      { event: 'Stop', command: 'notify.sh' },
    ])
  })
  it('parseCodexHooks tolerante quando [hooks] não existe', () => {
    expect(parseCodexHooks('[other]\nfoo=1\n')).toEqual([])
  })

  it('parseClaudePermissions extrai allow/deny', () => {
    expect(parseClaudePermissions({ allow: ['Bash(git *)'], deny: ['Bash(rm *)'] })).toEqual({ allow: ['Bash(git *)'], deny: ['Bash(rm *)'] })
  })
  it('parseClaudePermissions tolerante a ausência', () => {
    expect(parseClaudePermissions(undefined)).toEqual({ allow: [], deny: [] })
    expect(parseClaudePermissions({ allow: 'not-array' })).toEqual({ allow: [], deny: [] })
  })

  it('parseCodexPermissions extrai allow/deny de [permissions]', () => {
    const toml = '[permissions]\nallow = ["exec", "read"]\ndeny = ["net"]\n'
    expect(parseCodexPermissions(toml)).toEqual({ allow: ['exec', 'read'], deny: ['net'] })
  })
  it('parseCodexPermissions tolerante quando ausente', () => {
    expect(parseCodexPermissions('')).toEqual({ allow: [], deny: [] })
  })
})

describe('readMcps', () => {
  it('lê mcpServers de ~/.claude.json (scope user)', () => {
    writeJson(join(root, '.claude.json'), { mcpServers: { brave: {}, github: {} } })
    const items = readMcps({ home: root, projectRoot: () => null })
    expect(items).toEqual([
      { kind: 'mcp', name: 'brave', cli: ['claude'], scope: 'user' },
      { kind: 'mcp', name: 'github', cli: ['claude'], scope: 'user' },
    ])
  })

  it('lê .mcp.json do projeto (scope project) e agrega cli quando o mesmo nome existe também no codex', () => {
    const proj = join(root, 'proj')
    mkdirSync(proj, { recursive: true })
    writeJson(join(proj, '.mcp.json'), { mcpServers: { shared: {} } })
    mkdirSync(join(root, '.codex'), { recursive: true })
    writeFileSync(join(root, '.codex', 'config.toml'), '[mcp_servers.shared]\ncommand="x"\n')
    const items = readMcps({ home: root, projectRoot: () => proj })
    expect(items).toEqual([{ kind: 'mcp', name: 'shared', cli: ['claude', 'codex'], scope: 'project' }])
  })

  it('dir/arquivo ausente → lista vazia (sem erro)', () => {
    expect(readMcps({ home: join(root, 'nope'), projectRoot: () => null })).toEqual([])
  })

  it('lê mcpServers do gemini settings.json', () => {
    writeJson(join(root, '.gemini', 'settings.json'), { mcpServers: { foo: {} } })
    const items = readMcps({ home: root, projectRoot: () => null })
    expect(items).toEqual([{ kind: 'mcp', name: 'foo', cli: ['gemini'], scope: 'user' }])
  })

  it('JSON malformado é ignorado sem lançar', () => {
    mkdirSync(root, { recursive: true })
    writeFileSync(join(root, '.claude.json'), '{ not valid json')
    expect(readMcps({ home: root, projectRoot: () => null })).toEqual([])
  })
})

describe('readHooks', () => {
  it('lê hooks do settings.json do claude (user)', () => {
    writeJson(join(root, '.claude', 'settings.json'), {
      hooks: { PreToolUse: [{ hooks: [{ type: 'command', command: 'echo hi', timeout: 5 }] }] },
    })
    const items = readHooks({ home: root, projectRoot: () => null })
    expect(items).toEqual([{
      kind: 'hook', event: 'PreToolUse', command: 'echo hi',
      source: join(root, '.claude', 'settings.json'), cli: ['claude'], timeoutMs: 5000,
    }])
  })

  it('agrega hooks de user + project + codex', () => {
    const proj = join(root, 'proj')
    writeJson(join(root, '.claude', 'settings.json'), { hooks: { Stop: [{ hooks: [{ type: 'command', command: 'a' }] }] } })
    writeJson(join(proj, '.claude', 'settings.json'), { hooks: { Stop: [{ hooks: [{ type: 'command', command: 'b' }] }] } })
    mkdirSync(join(root, '.codex'), { recursive: true })
    writeFileSync(join(root, '.codex', 'config.toml'), '[hooks]\nStop = "c"\n')
    const items = readHooks({ home: root, projectRoot: () => proj })
    expect(items).toHaveLength(3)
    expect(items.map((i) => i.command).sort()).toEqual(['a', 'b', 'c'])
  })

  it('ausência total → lista vazia', () => {
    expect(readHooks({ home: join(root, 'nope'), projectRoot: () => null })).toEqual([])
  })
})

describe('readRules', () => {
  it('lê permissions.allow/deny do settings.json (user)', () => {
    writeJson(join(root, '.claude', 'settings.json'), { permissions: { allow: ['Bash(git *)'], deny: ['Bash(rm *)'] } })
    const items = readRules({ home: root, projectRoot: () => null })
    expect(items).toHaveLength(1)
    expect(items[0]).toMatchObject({ allow: 1, deny: 1, cli: 'claude', scope: 'user' })
    expect(items[0].entries).toEqual([
      { type: 'allow', pattern: 'Bash(git *)' },
      { type: 'deny', pattern: 'Bash(rm *)' },
    ])
  })

  it('sem allow/deny → nenhum RuleItem (não polui com vazio)', () => {
    writeJson(join(root, '.claude', 'settings.json'), { permissions: {} })
    expect(readRules({ home: root, projectRoot: () => null })).toEqual([])
  })

  it('agrega user + project + codex', () => {
    const proj = join(root, 'proj')
    writeJson(join(root, '.claude', 'settings.json'), { permissions: { allow: ['a'] } })
    writeJson(join(proj, '.claude', 'settings.json'), { permissions: { deny: ['b'] } })
    mkdirSync(join(root, '.codex'), { recursive: true })
    writeFileSync(join(root, '.codex', 'config.toml'), '[permissions]\nallow = ["exec"]\n')
    const items = readRules({ home: root, projectRoot: () => proj })
    expect(items).toHaveLength(3)
  })
})

describe('readTools', () => {
  it('lista estática não vazia por CLI, sem duplicar nomes', () => {
    const items = readTools()
    expect(items.length).toBeGreaterThan(0)
    const names = items.map((i) => i.name)
    expect(new Set(names).size).toBe(names.length)
    expect(items.every((i) => i.cli.length > 0)).toBe(true)
  })
})

describe('readPlugins', () => {
  it('dir inexistente → lista vazia', () => {
    expect(readPlugins({ home: join(root, 'nope'), projectRoot: () => null })).toEqual([])
  })

  it('layout marketplaces/<grupo>/<plugin>/.claude-plugin/plugin.json', () => {
    const pluginDir = join(root, '.claude', 'plugins', 'marketplaces', 'acme', 'super-plugin')
    mkdirSync(join(pluginDir, '.claude-plugin'), { recursive: true })
    writeFileSync(join(pluginDir, '.claude-plugin', 'plugin.json'), JSON.stringify({ name: 'Super Plugin', description: 'faz coisas' }))
    const items = readPlugins({ home: root, projectRoot: () => null })
    expect(items).toEqual([{ kind: 'plugin', name: 'Super Plugin', description: 'faz coisas', group: 'acme', cli: ['claude'] }])
  })

  it('fallback genérico quando não há marketplaces/: 2 níveis grupo/plugin sem manifesto', () => {
    mkdirSync(join(root, '.claude', 'plugins', 'some-source', 'a-plugin'), { recursive: true })
    const items = readPlugins({ home: root, projectRoot: () => null })
    expect(items).toEqual([{ kind: 'plugin', name: 'a-plugin', description: '', group: 'some-source', cli: ['claude'] }])
  })
})

describe('readInventory (dispatcher)', () => {
  it('dispatcha para o parser certo por kind', () => {
    writeJson(join(root, '.claude.json'), { mcpServers: { x: {} } })
    const deps = { home: root, projectRoot: () => null }
    expect(readInventory('mcps', deps)).toEqual(readMcps(deps))
    expect(readInventory('tools', deps)).toEqual(readTools())
    expect(readInventory('plugins', deps)).toEqual(readPlugins(deps))
  })
})
