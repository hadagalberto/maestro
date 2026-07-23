import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, rmSync, existsSync, readFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { installCatalogItem, uninstallCatalogItem, installedClisForCatalogItem } from './installByType'
import type { CatalogItem } from '@shared/skills'

let home: string
beforeEach(() => { home = mkdtempSync(join(tmpdir(), 'maestro-installbytype-')) })
afterEach(() => { rmSync(home, { recursive: true, force: true }) })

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
