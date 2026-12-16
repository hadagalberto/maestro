import { describe, it, expect, vi } from 'vitest'
import { mkdtempSync, rmSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import type { IncomingMessage } from 'node:http'

const { mockStore, data } = vi.hoisted(() => {
  const data: Record<string, unknown> = {}
  const mockStore = { get: (k: string) => data[k], set: vi.fn((k: string, v: unknown) => { data[k] = v }) }
  return { mockStore, data }
})
vi.mock('electron-store', () => ({ default: vi.fn(function () { return mockStore }) }))

import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { readBody, startQueen } from './server'
import { QueenAuth } from './auth'
import { Mailbox } from './mailbox'
import { AgentTree } from './agentTree'
import { PinsStore } from '../pins/pinsStore'
import { MemoryStore } from '../memory/memoryStore'
import { MissionStore } from '../missions/missionStore'
import { HandoffStore } from './handoffStore'
import { SquadRuntime } from './squadRuntime'
import { WakeWriter } from './wake'
import { BriefingInjector } from './briefing'
import { RegistryClient } from '../catalog/registryClient'
import { CatalogStore } from '../catalog/catalogStore'
import { installSkill } from '../skills/installer'
import type { CatalogIndex } from '@shared/skills'

function deps(notify = vi.fn()): Parameters<typeof startQueen>[0] {
  const agentTree = new AgentTree(() => 1)
  return {
    discussionRunner: { start: vi.fn().mockResolvedValue({ id: 'd1' }) },
    discussionStore: { list: () => [{ id: 'd1', topic: 'T', status: 'done' } as never], get: () => null },
    effectiveEntries: () => ({ claude: { command: 'claude' } }),
    currentProject: () => null,
    isTrusted: () => true,
    mailbox: new Mailbox(() => 'm1', () => 1),
    bridge: { request: vi.fn().mockResolvedValue({ id: 'worker-x' }) },
    notify,
    agentTree,
    pins: new PinsStore(),
    onPinsChanged: vi.fn(),
    memory: new MemoryStore(),
    onMemoryChanged: vi.fn(),
    missions: new MissionStore(),
    worktrees: { add: vi.fn(), remove: vi.fn(), list: vi.fn(), prune: vi.fn() },
    onMissionsChanged: vi.fn(),
    roleOf: (id: string) => agentTree.roleOf(id),
    hasTerminal: (id: string) => agentTree.get(id) !== undefined,
    handoffs: new HandoffStore(() => 1),
    squad: new SquadRuntime({ kill: vi.fn(async () => {}) }),
    wake: new WakeWriter({ write: vi.fn(), isRunning: (id: string) => agentTree.get(id)?.status === 'running' }),
    briefing: new BriefingInjector({ write: vi.fn() }),
    paneRole: (id: string) => agentTree.roleOf(id) ?? null,
    missionOf: () => null,
    resolveAgent: (name: string) => ({ profileId: name, agentName: name }),
    onHandoffsChanged: vi.fn(),
    catalog: { search: vi.fn().mockResolvedValue([]), install: vi.fn().mockResolvedValue({ path: '/x' }) },
    recipes: { list: () => [], get: () => null, save: vi.fn() },
    cron: { create: vi.fn(), list: () => [], delete: vi.fn() },
    onRecipesChanged: vi.fn(),
    onCronChanged: vi.fn(),
    media: { list: () => [], isReady: () => false, reveal: () => null, defaultFor: () => null },
    history: { logActivity: vi.fn() },
  }
}

async function connect(url: string, token: string) {
  const transport = new StreamableHTTPClientTransport(new URL(url), { requestInit: { headers: { Authorization: `Bearer ${token}` } } })
  const client = new Client({ name: 'test', version: '1' })
  await client.connect(transport)
  return { client, transport }
}

describe('Queen integration (real MCP client)', () => {
  it('decodes UTF-8 correctly when a character spans request chunks', async () => {
    // RFC 8259 section 8.1 defines UTF-8 JSON on the wire. U+00E9 encodes to C3 A9.
    const stream = Readable.from([Buffer.from('{"name":"caf'), Buffer.of(0xc3), Buffer.of(0xa9), Buffer.from('"}')])
    expect(await readBody(stream as IncomingMessage)).toEqual({ name: 'café' })
  })

  it('returns client errors for invalid and oversized JSON over loopback', async () => {
    const h = await startQueen(deps(), new QueenAuth('fixture-admin'))
    try {
      const post = (body: string) => fetch(h.url, {
        method: 'POST', body, signal: AbortSignal.timeout(3000),
        headers: { Authorization: 'Bearer fixture-admin', 'Content-Type': 'application/json' },
      })
      expect((await post('{')).status).toBe(400)
      expect((await post(' '.repeat(4 * 1024 * 1024 + 1))).status).toBe(413)
    } finally { await h.close() }
  })
  it('lista tools e chama main-owned tools via Streamable HTTP + bearer', async () => {
    const notify = vi.fn()
    const auth = new QueenAuth('tok')
    const h = await startQueen(deps(notify), auth)
    try {
      const { client, transport } = await connect(h.url, 'tok')
      const tools = await client.listTools()
      expect(tools.tools.map((t) => t.name)).toContain('notify')
      // 31 (F0-F4) + catalog_search + catalog_install + memory_write + memory_read (F6) +
      // 6 tools de receitas/cron (F8); agent_invoke só p/ orquestrador identificado.
      // Asserção por inclusão (não por contagem exata) — outras fases também adicionam tools.
      for (const name of [
        'recipe_list', 'recipe_get', 'recipe_save', 'cron_create', 'cron_list', 'cron_delete',
        'image_generate', 'video_generate', 'audio_generate', 'media_providers',
      ]) {
        expect(tools.tools.map((t) => t.name)).toContain(name)
      }
      expect(tools.tools.length).toBe(45)

      await client.callTool({ name: 'notify', arguments: { title: 'T', body: 'B' } })
      expect(notify).toHaveBeenCalledWith('T', 'B')

      await client.callTool({ name: 'send_message', arguments: { from: 'a', to: 'b', text: 'hi' } })
      const inbox = await client.callTool({ name: 'read_inbox', arguments: { agent: 'b' } })
      expect((inbox.content as { text: string }[])[0].text).toContain('hi')

      const list = await client.callTool({ name: 'list_discussions', arguments: {} })
      expect((list.content as { text: string }[])[0].text).toContain('d1')

      await transport.close()
    } finally { await h.close() }
  })

  it('list_agents + await_agent via client', async () => {
    const d = deps()
    d.agentTree.open({ id: 'root', name: 'root', command: 'x' })
    const auth = new QueenAuth('tok')
    const h = await startQueen(d, auth)
    try {
      const { client, transport } = await connect(h.url, 'tok')
      const list = await client.callTool({ name: 'list_agents', arguments: {} })
      expect((list.content as { text: string }[])[0].text).toContain('root')
      const p = client.callTool({ name: 'await_agent', arguments: { id: 'root', timeoutMs: 5000 } })
      d.agentTree.markExited('root', 0)
      const r = await p
      expect((r.content as { text: string }[])[0].text).toContain('"exitCode":0')
      await transport.close()
    } finally { await h.close() }
  })

  it('rejeita sem token', async () => {
    const h = await startQueen(deps(), new QueenAuth('tok'))
    try {
      const transport = new StreamableHTTPClientTransport(new URL(h.url)) // no auth header
      const client = new Client({ name: 'test', version: '1' })
      await expect(client.connect(transport)).rejects.toBeTruthy()
    } finally { await h.close() }
  })

  // F4 §4.10 / §7: identidade e toolset decididos no initialize a partir do token por-pane
  it('token puro vê toolset completo; token por-pane de scout vê só a matriz (sem agent_invoke)', async () => {
    const d = deps()
    d.agentTree.open({ id: 'scout-pane', name: 'scout', command: 'claude', role: 'scout' })
    const auth = new QueenAuth('tok')
    const h = await startQueen(d, auth)
    try {
      // sessão A: token puro → toolset completo (retrocompat), sem agent_invoke
      const full = await connect(h.url, 'tok')
      const fullNames = (await full.client.listTools()).tools.map((t) => t.name)
      expect(fullNames).toContain('spawn_terminal')
      expect(fullNames).toContain('handoff_submit')
      expect(fullNames).not.toContain('agent_invoke')
      expect(fullNames.length).toBe(45)

      // sessão B: token por-pane de nó scout → só matriz scout (+ handoff_* + catalog_search + recipe/cron leitura)
      const scout = await connect(h.url, auth.issuePaneToken('scout-pane'))
      const scoutNames = (await scout.client.listTools()).tools.map((t) => t.name)
      expect(scoutNames).toContain('list_terminals')
      expect(scoutNames).toContain('read_inbox')
      expect(scoutNames).toContain('task_list')
      expect(scoutNames).toContain('handoff_submit')
      expect(scoutNames).toContain('handoff_list')
      expect(scoutNames).toContain('catalog_search')
      expect(scoutNames).toContain('memory_read')
      expect(scoutNames).toContain('recipe_list')
      expect(scoutNames).toContain('recipe_get')
      expect(scoutNames).toContain('cron_list')
      expect(scoutNames).toContain('media_providers')
      expect(scoutNames).not.toContain('spawn_terminal')
      expect(scoutNames).not.toContain('write_terminal')
      expect(scoutNames).not.toContain('create_pin')
      expect(scoutNames).not.toContain('task_create')
      expect(scoutNames).not.toContain('catalog_install')
      expect(scoutNames).not.toContain('memory_write')
      expect(scoutNames).not.toContain('agent_invoke')
      expect(scoutNames).not.toContain('recipe_save')
      expect(scoutNames).not.toContain('cron_create')
      expect(scoutNames).not.toContain('cron_delete')
      expect(scoutNames).not.toContain('image_generate')
      expect(scoutNames).not.toContain('video_generate')
      expect(scoutNames).not.toContain('audio_generate')
      expect(scoutNames.length).toBe(22)

      const r = await scout.client.callTool({ name: 'spawn_terminal', arguments: { profileId: 'claude' } })
      expect(r.isError).toBe(true)
      const text = (r.content as { text?: string }[]).map((c) => c.text ?? '').join(' ')
      expect(text.toLowerCase()).toMatch(/not found|unknown tool|tool .* not/)

      await full.transport.close()
      await scout.transport.close()
    } finally { await h.close() }
  })

  it('orchestrator identificado vê agent_invoke; worker não', async () => {
    const d = deps()
    d.agentTree.open({ id: 'orch-pane', name: 'maestro', command: 'claude', role: 'orchestrator' })
    d.agentTree.open({ id: 'worker-pane', name: 'exec', command: 'claude', role: 'executor' })
    const auth = new QueenAuth('tok')
    const h = await startQueen(d, auth)
    try {
      const orch = await connect(h.url, auth.issuePaneToken('orch-pane'))
      const orchNames = (await orch.client.listTools()).tools.map((t) => t.name)
      expect(orchNames).toContain('agent_invoke')

      const worker = await connect(h.url, auth.issuePaneToken('worker-pane'))
      const workerNames = (await worker.client.listTools()).tools.map((t) => t.name)
      expect(workerNames).not.toContain('agent_invoke')
      expect(workerNames).toContain('handoff_submit')

      await orch.transport.close()
      await worker.transport.close()
    } finally { await h.close() }
  })

  it('handoff_submit inválido → isError com "refaça"; válido → handoff_list retorna', async () => {
    const d = deps()
    d.agentTree.open({ id: 'orch-pane', name: 'maestro', command: 'claude', role: 'orchestrator' })
    d.agentTree.open({ id: 'worker-pane', name: 'exec-1', command: 'claude', role: 'executor', parentId: 'orch-pane' })
    const auth = new QueenAuth('tok')
    const h = await startQueen(d, auth)
    try {
      const w = await connect(h.url, auth.issuePaneToken('worker-pane'))
      const bad = await w.client.callTool({ name: 'handoff_submit', arguments: { status: 'done', summary: 'curto', artifacts: [] } })
      expect(bad.isError).toBe(true)
      expect((bad.content as { text?: string }[]).map((c) => c.text ?? '').join(' ')).toMatch(/refaça/)

      const good = await w.client.callTool({ name: 'handoff_submit', arguments: {
        status: 'done', summary: 'entrega completa com contexto suficiente para o maestro',
        artifacts: [{ path: 'src/x.ts', description: 'feito' }], keepPane: true,
      } })
      expect(good.isError).toBeFalsy()

      const listed = await w.client.callTool({ name: 'handoff_list', arguments: {} })
      const body = JSON.parse((listed.content as { text: string }[])[0].text)
      expect(body).toHaveLength(1)
      expect(body[0].from.terminalId).toBe('worker-pane')

      await w.transport.close()
    } finally { await h.close() }
  })

  // --- F5 §7: catalog_search/catalog_install contra um RegistryClient real (fetch fake) ---

  const catalogIndex: CatalogIndex = {
    version: 1,
    updatedAt: '2026-01-01',
    items: [{
      id: 'git-worktrees', name: 'Git Worktrees', description: 'helpers de worktree', version: '1.0.0',
      tags: ['git'], clis: ['claude'], dir: 'skills/git-worktrees', files: ['SKILL.md'],
    }],
  }

  function fakeRegistry() {
    const cache = new CatalogStore()
    const fetchText = vi.fn().mockResolvedValue(JSON.stringify(catalogIndex))
    const fetchBin = vi.fn().mockResolvedValue(Buffer.from('---\nname: git-worktrees\n---\nbody\n'))
    return new RegistryClient(() => 'https://reg.example', { fetchText, fetchBin, now: () => Date.now(), cache })
  }

  it('catalog_search via cliente MCP real devolve os itens do RegistryClient (fetch fake)', async () => {
    const d = deps()
    const rc = fakeRegistry()
    d.catalog = {
      search: async (query, cli) => (await rc.search(query, cli)).map((it) => ({ ...it, installed: [] })),
      install: vi.fn(),
    }
    const h = await startQueen(d, new QueenAuth('tok'))
    try {
      const { client, transport } = await connect(h.url, 'tok')
      const r = await client.callTool({ name: 'catalog_search', arguments: { query: 'worktree' } })
      const body = JSON.parse((r.content as { text: string }[])[0].text)
      expect(body).toHaveLength(1)
      expect(body[0].id).toBe('git-worktrees')
      await transport.close()
    } finally { await h.close() }
  })

  it('catalog_install via cliente MCP real grava a skill num dir temporário', async () => {
    const targetDir = mkdtempSync(join(tmpdir(), 'maestro-catalog-e2e-'))
    try {
      const d = deps()
      const rc = fakeRegistry()
      d.currentProject = () => '/proj'
      d.isTrusted = () => true
      d.catalog = {
        search: vi.fn(),
        install: async (id) => {
          const { index } = await rc.index()
          const item = index.items.find((it) => it.id === id)
          if (!item) throw new Error('não encontrada')
          const files = await rc.fetchItemFiles(item)
          return installSkill({ id: item.id, files, targetDir })
        },
      }
      const h = await startQueen(d, new QueenAuth('tok'))
      try {
        const { client, transport } = await connect(h.url, 'tok')
        const r = await client.callTool({ name: 'catalog_install', arguments: { id: 'git-worktrees' } })
        expect(r.isError).toBeFalsy()
        const body = JSON.parse((r.content as { text: string }[])[0].text)
        expect(body.path).toBe(join(targetDir, 'git-worktrees'))
        expect(existsSync(join(targetDir, 'git-worktrees', 'SKILL.md'))).toBe(true)
        await transport.close()
      } finally { await h.close() }
    } finally {
      rmSync(targetDir, { recursive: true, force: true })
    }
  })

  // --- F6 §7: memory_write → memory_read round-trip main-owned (sem renderer) ---

  it('memory_write → memory_read round-trip via cliente MCP real', async () => {
    const d = deps()
    const root = mkdtempSync(join(tmpdir(), 'maestro-memory-e2e-'))
    d.currentProject = () => root
    const h = await startQueen(d, new QueenAuth('tok'))
    try {
      const { client, transport } = await connect(h.url, 'tok')
      const written = await client.callTool({ name: 'memory_write', arguments: { text: 'deploy é via Coolify', tags: ['deploy'] } })
      expect(written.isError).toBeFalsy()
      const fact = JSON.parse((written.content as { text: string }[])[0].text)
      expect(fact).toMatchObject({ text: 'deploy é via Coolify', tags: ['deploy'], author: 'agent' })

      const read = await client.callTool({ name: 'memory_read', arguments: { query: 'coolify' } })
      const facts = JSON.parse((read.content as { text: string }[])[0].text)
      expect(facts).toHaveLength(1)
      expect(facts[0].id).toBe(fact.id)
      await transport.close()
    } finally { await h.close() }
  })

  // --- F8 §7: recipe_save → recipe_list → recipe_get roundtrip; cron_create/list/delete ---

  it('recipe_save → recipe_list → recipe_get round-trip via cliente MCP real', async () => {
    const savedRecipes: Array<{ id?: string; name: string; mode: string; roster: unknown[]; intake: unknown[]; gates: unknown[] }> = []
    const d = deps()
    d.recipes = {
      list: () => savedRecipes.map((r, i) => ({ ...r, id: r.id ?? `gen-${i}`, createdAt: 1, updatedAt: 1 }) as never),
      get: (id: string) => (savedRecipes.find((r) => r.id === id) ? ({ ...savedRecipes.find((r) => r.id === id), createdAt: 1, updatedAt: 1 } as never) : null),
      save: (input) => { const rec = { ...input, id: input.id ?? 'saved-1' }; savedRecipes.push(rec); return { ...rec, createdAt: 1, updatedAt: 1 } as never },
    }
    const h = await startQueen(d, new QueenAuth('tok'))
    try {
      const { client, transport } = await connect(h.url, 'tok')
      const saved = await client.callTool({
        name: 'recipe_save',
        arguments: { recipe: { name: 'Minha receita', mode: 'free', roster: [{ role: 'executor' }], intake: [], gates: [] } },
      })
      expect(saved.isError).toBeFalsy()
      const { id } = JSON.parse((saved.content as { text: string }[])[0].text)
      expect(id).toBe('saved-1')

      const list = await client.callTool({ name: 'recipe_list', arguments: {} })
      const items = JSON.parse((list.content as { text: string }[])[0].text)
      expect(items.some((it: { id: string }) => it.id === id)).toBe(true)

      const got = await client.callTool({ name: 'recipe_get', arguments: { id } })
      expect(got.isError).toBeFalsy()
      expect(JSON.parse((got.content as { text: string }[])[0].text).name).toBe('Minha receita')
      await transport.close()
    } finally { await h.close() }
  })

  it('cron_create com expressão inválida → isError; cron_list/cron_delete via cliente MCP real', async () => {
    const jobs: Array<{ id: string; name: string; schedule: string; action: unknown; enabled: boolean; projectRoot: string; createdAt: number }> = []
    const d = deps()
    d.currentProject = () => '/proj'
    d.isTrusted = () => true
    d.cron = {
      create: (input) => {
        if (input.schedule === 'bogus') throw new Error('expressão cron inválida (use 5 campos)')
        const job = { id: `job-${jobs.length + 1}`, name: input.name, schedule: input.schedule, action: input.action, enabled: true, projectRoot: '/proj', createdAt: 1 }
        jobs.push(job)
        return job as never
      },
      list: () => jobs as never,
      delete: (id: string) => {
        const idx = jobs.findIndex((j) => j.id === id)
        if (idx < 0) return false
        jobs.splice(idx, 1)
        return true
      },
    }
    const h = await startQueen(d, new QueenAuth('tok'))
    try {
      const { client, transport } = await connect(h.url, 'tok')
      const invalid = await client.callTool({ name: 'cron_create', arguments: { name: 'x', schedule: 'bogus', recipeId: 'r1' } })
      expect(invalid.isError).toBe(true)

      const created = await client.callTool({ name: 'cron_create', arguments: { name: 'diário', schedule: '0 7 * * *', recipeId: 'builtin-autopilot' } })
      expect(created.isError).toBeFalsy()
      const job = JSON.parse((created.content as { text: string }[])[0].text)

      const list = await client.callTool({ name: 'cron_list', arguments: {} })
      expect(JSON.parse((list.content as { text: string }[])[0].text)).toHaveLength(1)

      const del = await client.callTool({ name: 'cron_delete', arguments: { id: job.id } })
      expect(del.isError).toBeFalsy()
      const listAfter = await client.callTool({ name: 'cron_list', arguments: {} })
      expect(JSON.parse((listAfter.content as { text: string }[])[0].text)).toHaveLength(0)
      await transport.close()
    } finally { await h.close() }
  })
})
