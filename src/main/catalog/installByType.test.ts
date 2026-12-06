import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, rmSync, existsSync, readFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  installCatalogItem, uninstallCatalogItem, installedClisForCatalogItem, mergeHookIntoSettings,
  mergeMcpIntoCodexToml, mergeMcpIntoJson, removeHookFromSettings, removeMcpFromCodexToml, removeMcpFromJson,
} from './installByType'
import type { RecipesStoreLike } from './installByType'
import type { CatalogItem } from '@shared/skills'
import type { Recipe, RecipeInput } from '@shared/recipes'

let home: string
beforeEach(() => { home = mkdtempSync(join(tmpdir(), 'maestro-installbytype-')) })
afterEach(() => { rmSync(home, { recursive: true, force: true }) })

describe('catalog configuration safety', () => {
  it('preserves subsequent user edits when the last managed entry is removed', () => {
    const hook = join(home, 'hook.json')
    mergeHookIntoSettings('hook', { event: 'Stop', hooks: [{ type: 'command', command: 'fixture' }] }, hook)
    writeFileSync(hook, JSON.stringify({ ...JSON.parse(readFileSync(hook, 'utf8')), theme: 'dark' }))
    removeHookFromSettings('hook', hook)
    expect(JSON.parse(readFileSync(hook, 'utf8'))).toEqual({ theme: 'dark' })

    const mcp = join(home, 'mcp.json')
    mergeMcpIntoJson('managed', { transport: 'stdio', command: 'fixture' }, mcp, 'claude')
    writeFileSync(mcp, JSON.stringify({ ...JSON.parse(readFileSync(mcp, 'utf8')), theme: 'dark' }))
    removeMcpFromJson('managed', mcp)
    expect(JSON.parse(readFileSync(mcp, 'utf8'))).toEqual({ theme: 'dark' })
  })

  it('leaves malformed JSON and unmanaged TOML entries intact', () => {
    const json = join(home, 'mcp.json')
    writeFileSync(json, '{ fixture')
    expect(() => mergeMcpIntoJson('managed', { transport: 'stdio', command: 'fixture' }, json, 'claude')).toThrow(/JSON inválida/)
    expect(readFileSync(json, 'utf8')).toBe('{ fixture')

    const toml = join(home, 'config.toml')
    const unrelated = '[mcp_servers.manual]\ncommand = "fixture-manual"\n'
    writeFileSync(toml, unrelated)
    removeMcpFromCodexToml('manual', toml)
    expect(readFileSync(toml, 'utf8')).toBe(unrelated)
    mergeMcpIntoCodexToml('managed', { transport: 'stdio', command: 'fixture' }, toml)
    writeFileSync(toml, readFileSync(toml, 'utf8') + '\n[settings]\nflag = true\n')
    removeMcpFromCodexToml('managed', toml)
    expect(readFileSync(toml, 'utf8')).toBe(unrelated + '\n[settings]\nflag = true\n')
  })

  it('refuses traversal-like IDs and leaves unmarked agent files intact', () => {
    const agents = join(home, '.claude', 'agents')
    mkdirSync(agents, { recursive: true })
    const manual = join(agents, 'manual.md')
    writeFileSync(manual, 'handwritten')
    expect(() => uninstallCatalogItem({ type: 'agent', id: '../manual', cli: 'claude', home })).toThrow(/id de catálogo inválido/)
    uninstallCatalogItem({ type: 'agent', id: 'manual', cli: 'claude', home })
    expect(readFileSync(manual, 'utf8')).toBe('handwritten')
  })
})

const baseItem = (over: Partial<CatalogItem>): CatalogItem => ({
  id: 'x', name: 'X', description: '', version: '1.0.0', tags: [], clis: ['claude'],
  dir: 'x', files: ['x'], ...over,
})

describe('installCatalogItem — skill (inalterado)', () => {
  it('delega para installSkill no installDir do CLI', () => {
    const item = baseItem({ id: 'my-skill', type: 'skill', dir: 'skills/my-skill', files: ['SKILL.md'] })
    const r = installCatalogItem({
      item, cli: 'claude', home,
      files: [{ rel: 'SKILL.md', content: Buffer.from('---\nname: my-skill\n---\nbody\n') }],
    })
    expect(r.path).toBe(join(home, '.claude', 'skills', 'my-skill'))
    expect(existsSync(join(r.path, 'SKILL.md'))).toBe(true)
  })
})

describe('installedClisForCatalogItem — presença por tipo', () => {
  const agentItem = baseItem({ id: 'ag1', type: 'agent', dir: 'agents/ag1', files: ['a.md'] })
  const hookItem = baseItem({ id: 'hk1', type: 'hook', dir: 'hooks/hk1', files: ['hook.json'] })
  const agentFiles = [{ rel: 'a.md', content: Buffer.from('---\nname: ag1\n---\nx\n') }]
  const hookFiles = [{ rel: 'hook.json', content: Buffer.from(JSON.stringify({ event: 'Stop', hooks: [{ type: 'command', command: 'echo hi' }] })) }]

  it('skill sempre [] aqui (resolvido pelo scanner)', () => {
    expect(installedClisForCatalogItem(baseItem({ id: 's', type: 'skill' }), home)).toEqual([])
  })
  it('agent: [] antes, [claude] depois de instalar', () => {
    expect(installedClisForCatalogItem(agentItem, home)).toEqual([])
    installCatalogItem({ item: agentItem, files: agentFiles, cli: 'claude', home })
    expect(installedClisForCatalogItem(agentItem, home)).toEqual(['claude'])
  })
  it('agent instalado à mão SEM marker → não conta como instalado', () => {
    mkdirSync(join(home, '.claude', 'agents'), { recursive: true })
    writeFileSync(join(home, '.claude', 'agents', 'ag1.md'), 'sem marker\n')
    expect(installedClisForCatalogItem(agentItem, home)).toEqual([])
  })
  it('hook: [] antes, [claude] depois; volta a [] após uninstall', () => {
    expect(installedClisForCatalogItem(hookItem, home)).toEqual([])
    installCatalogItem({ item: hookItem, files: hookFiles, cli: 'claude', home })
    expect(installedClisForCatalogItem(hookItem, home)).toEqual(['claude'])
    uninstallCatalogItem({ type: 'hook', id: 'hk1', cli: 'claude', home })
    expect(installedClisForCatalogItem(hookItem, home)).toEqual([])
  })
})

describe('installCatalogItem — agent', () => {
  const agentItem = baseItem({ id: 'code-reviewer', type: 'agent', dir: 'agents/code-reviewer', files: ['agent.md'] })
  const files = [{ rel: 'agent.md', content: Buffer.from('---\nname: code-reviewer\n---\nbody\n') }]

  it('grava <id>.md no agentsDir do CLI com marker managed-by', () => {
    const r = installCatalogItem({ item: agentItem, files, cli: 'claude', home })
    expect(r.path).toBe(join(home, '.claude', 'agents', 'code-reviewer.md'))
    const content = readFileSync(r.path, 'utf8')
    expect(content).toContain('<!-- managed-by: maestro -->')
    expect(content).toContain('body')
  })

  it('reinstalar substitui o conteúdo sem duplicar o marker', () => {
    installCatalogItem({ item: agentItem, files, cli: 'claude', home })
    const files2 = [{ rel: 'agent.md', content: Buffer.from('---\nname: code-reviewer\n---\nnovo\n') }]
    installCatalogItem({ item: agentItem, files: files2, cli: 'claude', home })
    const content = readFileSync(join(home, '.claude', 'agents', 'code-reviewer.md'), 'utf8')
    expect(content).toContain('novo')
    expect(content.match(/managed-by: maestro/g)).toHaveLength(1)
  })

  it('recusa sobrescrever arquivo de agente existente sem marker', () => {
    mkdirSync(join(home, '.claude', 'agents'), { recursive: true })
    writeFileSync(join(home, '.claude', 'agents', 'code-reviewer.md'), '---\nname: foreign\n---\nfora do maestro\n')
    expect(() => installCatalogItem({ item: agentItem, files, cli: 'claude', home }))
      .toThrow(/não gerenciado pelo Maestro/)
    expect(readFileSync(join(home, '.claude', 'agents', 'code-reviewer.md'), 'utf8')).toContain('fora do maestro')
  })

  it('cli sem agentsDir conhecido recusa com mensagem amigável', () => {
    expect(() => installCatalogItem({ item: agentItem, files, cli: 'codex', home }))
      .toThrow(/não é suportada/)
  })

  it('uninstallCatalogItem remove o arquivo do agente', () => {
    installCatalogItem({ item: agentItem, files, cli: 'claude', home })
    uninstallCatalogItem({ type: 'agent', id: 'code-reviewer', cli: 'claude', home })
    expect(existsSync(join(home, '.claude', 'agents', 'code-reviewer.md'))).toBe(false)
  })
})

describe('installCatalogItem — hook', () => {
  const hookItem = baseItem({ id: 'stop-notify', type: 'hook', dir: 'hooks/stop-notify', files: ['hook.json'] })
  const hookFiles = [{
    rel: 'hook.json',
    content: Buffer.from(JSON.stringify({ event: 'Stop', hooks: [{ type: 'command', command: 'echo hi' }] })),
  }]
  const settingsPath = () => join(home, '.claude', 'settings.json')

  it('cria settings.json com o hook quando não existia nenhum (e cria backup-sentinela)', () => {
    const r = installCatalogItem({ item: hookItem, files: hookFiles, cli: 'claude', home })
    expect(r.path).toBe(settingsPath())
    const settings = JSON.parse(readFileSync(settingsPath(), 'utf8'))
    expect(settings.hooks.Stop).toHaveLength(1)
    expect(settings.hooks.Stop[0]._maestroId).toBe('stop-notify')
    expect(existsSync(settingsPath() + '.maestro-bak')).toBe(true)
    expect(readFileSync(settingsPath() + '.maestro-bak', 'utf8')).toBe('') // sentinela: settings.json não existia
  })

  it('merge preserva hooks/permissions pré-existentes do usuário + faz backup do conteúdo real', () => {
    mkdirSync(join(home, '.claude'), { recursive: true })
    const original = {
      hooks: { Stop: [{ matcher: 'user-existing', hooks: [{ type: 'command', command: 'existing-cmd' }] }] },
      permissions: { allow: ['Bash'] },
    }
    writeFileSync(settingsPath(), JSON.stringify(original, null, 2))

    installCatalogItem({ item: hookItem, files: hookFiles, cli: 'claude', home })

    const settings = JSON.parse(readFileSync(settingsPath(), 'utf8'))
    expect(settings.permissions.allow).toEqual(['Bash'])
    expect(settings.hooks.Stop).toHaveLength(2)
    expect(settings.hooks.Stop.some((g: { matcher?: string }) => g.matcher === 'user-existing')).toBe(true)
    expect(settings.hooks.Stop.some((g: { _maestroId?: string }) => g._maestroId === 'stop-notify')).toBe(true)

    const backup = JSON.parse(readFileSync(settingsPath() + '.maestro-bak', 'utf8'))
    expect(backup).toEqual(original)
  })

  it('idempotente: reinstalar o mesmo id substitui o grupo em vez de duplicar', () => {
    installCatalogItem({ item: hookItem, files: hookFiles, cli: 'claude', home })
    const files2 = [{
      rel: 'hook.json',
      content: Buffer.from(JSON.stringify({ event: 'Stop', hooks: [{ type: 'command', command: 'echo mudou' }] })),
    }]
    installCatalogItem({ item: hookItem, files: files2, cli: 'claude', home })
    const settings = JSON.parse(readFileSync(settingsPath(), 'utf8'))
    expect(settings.hooks.Stop).toHaveLength(1)
    expect(settings.hooks.Stop[0].hooks[0].command).toBe('echo mudou')
  })

  it('uninstall remove só a entrada marcada e preserva hooks de outros itens do Maestro + do usuário', () => {
    mkdirSync(join(home, '.claude'), { recursive: true })
    writeFileSync(settingsPath(), JSON.stringify({
      hooks: { Stop: [{ matcher: 'user-existing', hooks: [{ type: 'command', command: 'existing-cmd' }] }] },
    }))
    installCatalogItem({ item: hookItem, files: hookFiles, cli: 'claude', home })
    const otherItem = baseItem({ id: 'format-reminder', type: 'hook', dir: 'hooks/format-reminder', files: ['hook.json'] })
    const otherFiles = [{
      rel: 'hook.json',
      content: Buffer.from(JSON.stringify({ event: 'PreToolUse', matcher: 'Edit', hooks: [{ type: 'command', command: 'echo fmt' }] })),
    }]
    installCatalogItem({ item: otherItem, files: otherFiles, cli: 'claude', home })

    uninstallCatalogItem({ type: 'hook', id: 'stop-notify', cli: 'claude', home })

    const settings = JSON.parse(readFileSync(settingsPath(), 'utf8'))
    expect(settings.hooks.Stop).toHaveLength(1)
    expect(settings.hooks.Stop[0].matcher).toBe('user-existing')
    expect(settings.hooks.PreToolUse[0]._maestroId).toBe('format-reminder')
    // format-reminder ainda gerenciado pelo Maestro → NÃO é a última entrada; backup persiste.
    expect(existsSync(settingsPath() + '.maestro-bak')).toBe(true)
  })

  it('uninstall da última entrada gerenciada restaura o backup original e o remove', () => {
    const original = { hooks: { Stop: [{ matcher: 'user-existing', hooks: [{ type: 'command', command: 'existing-cmd' }] }] } }
    mkdirSync(join(home, '.claude'), { recursive: true })
    writeFileSync(settingsPath(), JSON.stringify(original))
    installCatalogItem({ item: hookItem, files: hookFiles, cli: 'claude', home })

    uninstallCatalogItem({ type: 'hook', id: 'stop-notify', cli: 'claude', home })

    expect(JSON.parse(readFileSync(settingsPath(), 'utf8'))).toEqual(original)
    expect(existsSync(settingsPath() + '.maestro-bak')).toBe(false)
  })

  it('uninstall quando settings.json não existia originalmente apaga o arquivo (restore do sentinela)', () => {
    installCatalogItem({ item: hookItem, files: hookFiles, cli: 'claude', home })
    expect(existsSync(settingsPath())).toBe(true)

    uninstallCatalogItem({ type: 'hook', id: 'stop-notify', cli: 'claude', home })

    expect(existsSync(settingsPath())).toBe(false)
    expect(existsSync(settingsPath() + '.maestro-bak')).toBe(false)
  })

  it('cli não-claude recusa instalação de hook', () => {
    expect(() => installCatalogItem({ item: hookItem, files: hookFiles, cli: 'gemini', home }))
      .toThrow(/não é suportada/)
  })

  it('definição de hook inválida (JSON malformado ou schema) rejeita com mensagem clara', () => {
    const badJson = [{ rel: 'hook.json', content: Buffer.from('{not json') }]
    expect(() => installCatalogItem({ item: hookItem, files: badJson, cli: 'claude', home }))
      .toThrow(/JSON de definição inválido/)

    const badSchema = [{ rel: 'hook.json', content: Buffer.from(JSON.stringify({ event: 'Stop' })) }]
    expect(() => installCatalogItem({ item: hookItem, files: badSchema, cli: 'claude', home }))
      .toThrow(/definição inválida/)
  })
})

describe('installCatalogItem — mcp', () => {
  const stdioItem = baseItem({ id: 'my-mcp', type: 'mcp', dir: 'mcp/my-mcp', files: ['mcp.json'], clis: ['claude', 'codex', 'gemini'] })
  const stdioFiles = [{
    rel: 'mcp.json',
    content: Buffer.from(JSON.stringify({ transport: 'stdio', command: 'npx', args: ['-y', 'some-mcp-server'], env: { FOO: 'bar' } })),
  }]
  const httpItem = baseItem({ id: 'remote-mcp', type: 'mcp', dir: 'mcp/remote-mcp', files: ['mcp.json'], clis: ['claude', 'codex', 'gemini'] })
  const httpFiles = [{
    rel: 'mcp.json',
    content: Buffer.from(JSON.stringify({ transport: 'http', url: 'https://example.com/mcp', headers: { Authorization: 'Bearer x' } })),
  }]

  describe('claude', () => {
    const claudeJsonPath = () => join(home, '.claude.json')

    it('stdio: cria ~/.claude.json com mcpServers[id] marcado + backup sentinela', () => {
      const r = installCatalogItem({ item: stdioItem, files: stdioFiles, cli: 'claude', home })
      expect(r.path).toBe(claudeJsonPath())
      const cfg = JSON.parse(readFileSync(claudeJsonPath(), 'utf8'))
      expect(cfg.mcpServers['my-mcp']).toEqual({ command: 'npx', args: ['-y', 'some-mcp-server'], env: { FOO: 'bar' }, _maestroId: 'my-mcp' })
      expect(existsSync(claudeJsonPath() + '.maestro-bak')).toBe(true)
      expect(readFileSync(claudeJsonPath() + '.maestro-bak', 'utf8')).toBe('')
    })

    it('http: grava {type:"http",url,headers}', () => {
      installCatalogItem({ item: httpItem, files: httpFiles, cli: 'claude', home })
      const cfg = JSON.parse(readFileSync(claudeJsonPath(), 'utf8'))
      expect(cfg.mcpServers['remote-mcp']).toEqual({
        type: 'http', url: 'https://example.com/mcp', headers: { Authorization: 'Bearer x' }, _maestroId: 'remote-mcp',
      })
    })

    it('merge preserva mcpServers/outras chaves pré-existentes do usuário', () => {
      mkdirSync(home, { recursive: true })
      const original = { theme: 'dark', mcpServers: { outro: { command: 'echo' } } }
      writeFileSync(claudeJsonPath(), JSON.stringify(original, null, 2))

      installCatalogItem({ item: stdioItem, files: stdioFiles, cli: 'claude', home })

      const cfg = JSON.parse(readFileSync(claudeJsonPath(), 'utf8'))
      expect(cfg.theme).toBe('dark')
      expect(cfg.mcpServers.outro).toEqual({ command: 'echo' })
      expect(cfg.mcpServers['my-mcp']._maestroId).toBe('my-mcp')
      expect(JSON.parse(readFileSync(claudeJsonPath() + '.maestro-bak', 'utf8'))).toEqual(original)
    })

    it('idempotente: reinstalar o mesmo id substitui a entrada em vez de duplicar', () => {
      installCatalogItem({ item: stdioItem, files: stdioFiles, cli: 'claude', home })
      const files2 = [{ rel: 'mcp.json', content: Buffer.from(JSON.stringify({ transport: 'stdio', command: 'novo-cmd' })) }]
      installCatalogItem({ item: stdioItem, files: files2, cli: 'claude', home })
      const cfg = JSON.parse(readFileSync(claudeJsonPath(), 'utf8'))
      expect(cfg.mcpServers['my-mcp'].command).toBe('novo-cmd')
    })

    it('recusa sobrescrever servidor pré-existente com o mesmo nome sem marker', () => {
      mkdirSync(home, { recursive: true })
      writeFileSync(claudeJsonPath(), JSON.stringify({ mcpServers: { 'my-mcp': { command: 'foreign' } } }))
      expect(() => installCatalogItem({ item: stdioItem, files: stdioFiles, cli: 'claude', home }))
        .toThrow(/não foi instalado pelo Maestro/)
    })

    it('uninstall remove só a entrada marcada e preserva as demais; restaura backup quando é a última', () => {
      installCatalogItem({ item: stdioItem, files: stdioFiles, cli: 'claude', home })
      installCatalogItem({ item: httpItem, files: httpFiles, cli: 'claude', home })

      uninstallCatalogItem({ type: 'mcp', id: 'my-mcp', cli: 'claude', home })
      let cfg = JSON.parse(readFileSync(claudeJsonPath(), 'utf8'))
      expect(cfg.mcpServers['my-mcp']).toBeUndefined()
      expect(cfg.mcpServers['remote-mcp']._maestroId).toBe('remote-mcp')
      expect(existsSync(claudeJsonPath() + '.maestro-bak')).toBe(true)

      uninstallCatalogItem({ type: 'mcp', id: 'remote-mcp', cli: 'claude', home })
      expect(existsSync(claudeJsonPath())).toBe(false)
      expect(existsSync(claudeJsonPath() + '.maestro-bak')).toBe(false)
      void cfg
    })
  })

  describe('gemini', () => {
    const geminiSettingsPath = () => join(home, '.gemini', 'settings.json')

    it('stdio: grava mcpServers[id] em ~/.gemini/settings.json', () => {
      const r = installCatalogItem({ item: stdioItem, files: stdioFiles, cli: 'gemini', home })
      expect(r.path).toBe(geminiSettingsPath())
      const cfg = JSON.parse(readFileSync(geminiSettingsPath(), 'utf8'))
      expect(cfg.mcpServers['my-mcp']).toEqual({ command: 'npx', args: ['-y', 'some-mcp-server'], env: { FOO: 'bar' }, _maestroId: 'my-mcp' })
    })

    it('http: usa a convenção httpUrl (mesma de mergeGemini em mcp/inject.ts)', () => {
      installCatalogItem({ item: httpItem, files: httpFiles, cli: 'gemini', home })
      const cfg = JSON.parse(readFileSync(geminiSettingsPath(), 'utf8'))
      expect(cfg.mcpServers['remote-mcp']).toEqual({
        httpUrl: 'https://example.com/mcp', headers: { Authorization: 'Bearer x' }, _maestroId: 'remote-mcp',
      })
    })

    it('uninstall simétrico remove a entrada', () => {
      installCatalogItem({ item: stdioItem, files: stdioFiles, cli: 'gemini', home })
      uninstallCatalogItem({ type: 'mcp', id: 'my-mcp', cli: 'gemini', home })
      expect(existsSync(geminiSettingsPath())).toBe(false)
    })
  })

  describe('codex', () => {
    const codexTomlPath = () => join(home, '.codex', 'config.toml')

    it('stdio: escreve bloco [mcp_servers.<id>] marcado no config.toml', () => {
      const r = installCatalogItem({ item: stdioItem, files: stdioFiles, cli: 'codex', home })
      expect(r.path).toBe(codexTomlPath())
      const raw = readFileSync(codexTomlPath(), 'utf8')
      expect(raw).toContain('[mcp_servers.my-mcp] # _maestroId=my-mcp')
      expect(raw).toContain('command = "npx"')
      expect(raw).toContain('args = ["-y", "some-mcp-server"]')
      expect(raw).toContain('env = { FOO = "bar" }')
    })

    it('http: escreve bloco com url + http_headers (inline table) no config.toml', () => {
      const r = installCatalogItem({ item: httpItem, files: httpFiles, cli: 'codex', home })
      expect(r.path).toBe(codexTomlPath())
      const raw = readFileSync(codexTomlPath(), 'utf8')
      expect(raw).toContain('[mcp_servers.remote-mcp] # _maestroId=remote-mcp')
      expect(raw).toContain('url = "https://example.com/mcp"')
      expect(raw).toContain('http_headers = { Authorization = "Bearer x" }')
      expect(raw).not.toContain('[mcp_servers.remote-mcp.')
    })

    it('http: sem headers, escreve só a chave url', () => {
      const noHeaderFiles = [{ rel: 'mcp.json', content: Buffer.from(JSON.stringify({ transport: 'http', url: 'https://example.com/mcp' })) }]
      installCatalogItem({ item: httpItem, files: noHeaderFiles, cli: 'codex', home })
      const raw = readFileSync(codexTomlPath(), 'utf8')
      expect(raw).toContain('url = "https://example.com/mcp"')
      expect(raw).not.toContain('http_headers')
    })

    it('http: header com placeholder de env (${...}) recusa com mensagem amigável', () => {
      const envHeaderFiles = [{
        rel: 'mcp.json',
        content: Buffer.from(JSON.stringify({ transport: 'http', url: 'https://example.com/mcp', headers: { Authorization: 'Bearer ${TOKEN}' } })),
      }]
      expect(() => installCatalogItem({ item: httpItem, files: envHeaderFiles, cli: 'codex', home }))
        .toThrow(/http_headers do codex aceita só valores literais/)
      expect(existsSync(codexTomlPath())).toBe(false)
    })

    it('http: uninstall remove o bloco e restaura backup quando é o último gerenciado', () => {
      const original = '[mcp_servers.outro]\ncommand = "echo"\n'
      mkdirSync(join(home, '.codex'), { recursive: true })
      writeFileSync(codexTomlPath(), original)
      installCatalogItem({ item: httpItem, files: httpFiles, cli: 'codex', home })

      uninstallCatalogItem({ type: 'mcp', id: 'remote-mcp', cli: 'codex', home })

      expect(readFileSync(codexTomlPath(), 'utf8')).toBe(original)
      expect(existsSync(codexTomlPath() + '.maestro-bak')).toBe(false)
    })

    it('merge preserva conteúdo TOML pré-existente do usuário', () => {
      mkdirSync(join(home, '.codex'), { recursive: true })
      const original = '[model]\nname = "gpt-5"\n\n[mcp_servers.outro]\ncommand = "echo"\n'
      writeFileSync(codexTomlPath(), original)

      installCatalogItem({ item: stdioItem, files: stdioFiles, cli: 'codex', home })

      const raw = readFileSync(codexTomlPath(), 'utf8')
      expect(raw).toContain('[model]')
      expect(raw).toContain('[mcp_servers.outro]')
      expect(raw).toContain('[mcp_servers.my-mcp] # _maestroId=my-mcp')
      expect(readFileSync(codexTomlPath() + '.maestro-bak', 'utf8')).toBe(original)
    })

    it('idempotente: reinstalar substitui o bloco em vez de duplicar', () => {
      installCatalogItem({ item: stdioItem, files: stdioFiles, cli: 'codex', home })
      const files2 = [{ rel: 'mcp.json', content: Buffer.from(JSON.stringify({ transport: 'stdio', command: 'novo-cmd' })) }]
      installCatalogItem({ item: stdioItem, files: files2, cli: 'codex', home })
      const raw = readFileSync(codexTomlPath(), 'utf8')
      expect(raw.match(/\[mcp_servers\.my-mcp\]/g)).toHaveLength(1)
      expect(raw).toContain('command = "novo-cmd"')
    })

    it('recusa sobrescrever tabela pré-existente com o mesmo nome sem marker', () => {
      mkdirSync(join(home, '.codex'), { recursive: true })
      writeFileSync(codexTomlPath(), '[mcp_servers.my-mcp]\ncommand = "foreign"\n')
      expect(() => installCatalogItem({ item: stdioItem, files: stdioFiles, cli: 'codex', home }))
        .toThrow(/não foi instalado pelo Maestro/)
    })

    it('uninstall remove só o bloco marcado e restaura backup quando é o último gerenciado', () => {
      const original = '[mcp_servers.outro]\ncommand = "echo"\n'
      mkdirSync(join(home, '.codex'), { recursive: true })
      writeFileSync(codexTomlPath(), original)
      installCatalogItem({ item: stdioItem, files: stdioFiles, cli: 'codex', home })

      uninstallCatalogItem({ type: 'mcp', id: 'my-mcp', cli: 'codex', home })

      expect(readFileSync(codexTomlPath(), 'utf8')).toBe(original)
      expect(existsSync(codexTomlPath() + '.maestro-bak')).toBe(false)
    })
  })

  describe('installedClisForCatalogItem — mcp', () => {
    it('[] antes de instalar; [claude] depois; volta a [] após uninstall', () => {
      expect(installedClisForCatalogItem(stdioItem, home)).toEqual([])
      installCatalogItem({ item: stdioItem, files: stdioFiles, cli: 'claude', home })
      expect(installedClisForCatalogItem(stdioItem, home)).toEqual(['claude'])
      uninstallCatalogItem({ type: 'mcp', id: 'my-mcp', cli: 'claude', home })
      expect(installedClisForCatalogItem(stdioItem, home)).toEqual([])
    })

    it('detecta presença por CLI independentemente (claude + codex ao mesmo tempo)', () => {
      installCatalogItem({ item: stdioItem, files: stdioFiles, cli: 'claude', home })
      installCatalogItem({ item: stdioItem, files: stdioFiles, cli: 'codex', home })
      expect(installedClisForCatalogItem(stdioItem, home).sort()).toEqual(['claude', 'codex'])
    })

    it('servidor instalado à mão sem marker não conta como instalado', () => {
      mkdirSync(home, { recursive: true })
      writeFileSync(join(home, '.claude.json'), JSON.stringify({ mcpServers: { 'my-mcp': { command: 'foreign' } } }))
      expect(installedClisForCatalogItem(stdioItem, home)).toEqual([])
    })
  })

  it('definição de mcp inválida (JSON malformado, schema, ou sem arquivo .json) rejeita com mensagem clara', () => {
    expect(() => installCatalogItem({ item: stdioItem, files: [{ rel: 'readme.md', content: Buffer.from('x') }], cli: 'claude', home }))
      .toThrow(/não tem um arquivo \.json/)

    const badJson = [{ rel: 'mcp.json', content: Buffer.from('{not json') }]
    expect(() => installCatalogItem({ item: stdioItem, files: badJson, cli: 'claude', home }))
      .toThrow(/JSON de definição inválido/)

    const badSchema = [{ rel: 'mcp.json', content: Buffer.from(JSON.stringify({ transport: 'stdio' })) }]
    expect(() => installCatalogItem({ item: stdioItem, files: badSchema, cli: 'claude', home }))
      .toThrow(/definição inválida/)
  })
})

describe('installCatalogItem — recipe', () => {
  // fake em memória com o mesmo formato estrutural de RecipesStore (get/save/delete) —
  // installByType.ts não depende de electron-store, só da interface RecipesStoreLike.
  function fakeRecipesStore(builtinIds: string[] = []): RecipesStoreLike {
    const data = new Map<string, Recipe>()
    return {
      get: (id) => data.get(id) ?? null,
      save: (input: RecipeInput) => {
        if (input.id && builtinIds.includes(input.id)) throw new Error('receita da casa é somente leitura')
        const id = input.id ?? `gen-${data.size + 1}`
        const now = Date.now()
        const recipe: Recipe = {
          id,
          name: input.name,
          description: input.description,
          mode: input.mode,
          roster: input.roster,
          intake: input.intake,
          gates: input.gates,
          createdAt: data.get(id)?.createdAt ?? now,
          updatedAt: now,
        }
        data.set(id, recipe)
        return recipe
      },
      delete: (id) => data.delete(id),
    }
  }

  const recipeItem = baseItem({
    id: 'mst-triagem-bug', type: 'recipe', dir: 'recipes/mst-triagem-bug', files: ['recipe.json'],
    clis: ['claude', 'codex', 'gemini'],
  })
  const recipeFiles = [{
    rel: 'recipe.json',
    content: Buffer.from(JSON.stringify({
      name: 'Triagem de Bug',
      description: 'squad de repro + correção',
      mode: 'squad',
      roster: [{ role: 'orchestrator' }, { role: 'scout' }, { role: 'executor' }],
      intake: [{ id: 'sintoma', label: 'Sintoma observado' }],
      gates: [{ id: 'repro', label: 'Repro confirmada antes de corrigir' }],
    })),
  }]

  it('grava a receita no RecipesStore com id prefixado mkt-<item.id>', () => {
    const recipes = fakeRecipesStore()
    const r = installCatalogItem({ item: recipeItem, files: recipeFiles, cli: 'claude', home, recipes })
    expect(r.path).toBe('recipe:mkt-mst-triagem-bug')
    const saved = recipes.get('mkt-mst-triagem-bug')
    expect(saved?.name).toBe('Triagem de Bug')
    expect(saved?.roster).toHaveLength(3)
  })

  it('cli passado é ignorado — receita não pertence a nenhum CLI', () => {
    const recipes = fakeRecipesStore()
    installCatalogItem({ item: recipeItem, files: recipeFiles, cli: 'gemini', home, recipes })
    expect(recipes.get('mkt-mst-triagem-bug')).not.toBeNull()
  })

  it('reinstalar substitui o conteúdo (upsert pelo mesmo id, sem duplicar)', () => {
    const recipes = fakeRecipesStore()
    installCatalogItem({ item: recipeItem, files: recipeFiles, cli: 'claude', home, recipes })
    const files2 = [{
      rel: 'recipe.json',
      content: Buffer.from(JSON.stringify({
        name: 'Triagem de Bug v2', mode: 'squad', roster: [{ role: 'orchestrator' }, { role: 'executor' }], intake: [], gates: [],
      })),
    }]
    installCatalogItem({ item: recipeItem, files: files2, cli: 'claude', home, recipes })
    expect(recipes.get('mkt-mst-triagem-bug')?.name).toBe('Triagem de Bug v2')
  })

  it('id prefixado nunca colide com builtin-* nem com receita própria do usuário', () => {
    const recipes = fakeRecipesStore(['builtin-site-factory'])
    // uma receita do usuário salva com randomUUID (aqui simulado por um id qualquer não
    // prefixado) convive sem conflito com o id determinístico mkt-<item.id>.
    recipes.save({ id: 'user-own-recipe-id', name: 'Minha', mode: 'free', roster: [{ role: 'executor' }], intake: [], gates: [] })
    installCatalogItem({ item: recipeItem, files: recipeFiles, cli: 'claude', home, recipes })
    expect(recipes.get('user-own-recipe-id')).not.toBeNull()
    expect(recipes.get('mkt-mst-triagem-bug')).not.toBeNull()
    expect(() => recipes.get('builtin-site-factory')).not.toThrow()
  })

  it('sem RecipesStore injetado, recusa com mensagem clara (em vez de gravar em disco)', () => {
    expect(() => installCatalogItem({ item: recipeItem, files: recipeFiles, cli: 'claude', home }))
      .toThrow(/RecipesStore/)
  })

  it('uninstallCatalogItem remove a receita pelo id prefixado; idempotente se ausente', () => {
    const recipes = fakeRecipesStore()
    installCatalogItem({ item: recipeItem, files: recipeFiles, cli: 'claude', home, recipes })
    uninstallCatalogItem({ type: 'recipe', id: 'mst-triagem-bug', cli: 'claude', home, recipes })
    expect(recipes.get('mkt-mst-triagem-bug')).toBeNull()
    // segunda chamada (já removido) não lança
    expect(() => uninstallCatalogItem({ type: 'recipe', id: 'mst-triagem-bug', cli: 'claude', home, recipes })).not.toThrow()
  })

  it('uninstallCatalogItem sem RecipesStore injetado é no-op silencioso (nunca lança)', () => {
    expect(() => uninstallCatalogItem({ type: 'recipe', id: 'mst-triagem-bug', cli: 'claude', home })).not.toThrow()
  })

  describe('installedClisForCatalogItem — recipe', () => {
    it('[] antes de instalar; todos os clis declarados depois; [] após uninstall', () => {
      const recipes = fakeRecipesStore()
      expect(installedClisForCatalogItem(recipeItem, home, recipes)).toEqual([])
      installCatalogItem({ item: recipeItem, files: recipeFiles, cli: 'claude', home, recipes })
      expect(installedClisForCatalogItem(recipeItem, home, recipes)).toEqual(['claude', 'codex', 'gemini'])
      uninstallCatalogItem({ type: 'recipe', id: 'mst-triagem-bug', cli: 'claude', home, recipes })
      expect(installedClisForCatalogItem(recipeItem, home, recipes)).toEqual([])
    })

    it('sem RecipesStore injetado, presença é sempre []', () => {
      expect(installedClisForCatalogItem(recipeItem, home)).toEqual([])
    })
  })

  it('definição de receita inválida (JSON malformado, schema, ou sem arquivo .json) rejeita com mensagem clara', () => {
    const recipes = fakeRecipesStore()
    expect(() => installCatalogItem({ item: recipeItem, files: [{ rel: 'readme.md', content: Buffer.from('x') }], cli: 'claude', home, recipes }))
      .toThrow(/não tem um arquivo \.json/)

    const badJson = [{ rel: 'recipe.json', content: Buffer.from('{not json') }]
    expect(() => installCatalogItem({ item: recipeItem, files: badJson, cli: 'claude', home, recipes }))
      .toThrow(/JSON de definição inválido/)

    const badSchema = [{ rel: 'recipe.json', content: Buffer.from(JSON.stringify({ name: 'x' })) }]
    expect(() => installCatalogItem({ item: recipeItem, files: badSchema, cli: 'claude', home, recipes }))
      .toThrow(/definição inválida/)
  })
})
