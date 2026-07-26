// Catálogos READ-ONLY (molde CATALOG do Overclock): MCPs, Hooks, Rules, Tools, Plugins.
// Mesmo molde visual do SkillsPanel (abas + busca + badges de presença por CLI) — aqui sem
// nenhuma ação de mutação (instalar/editar/remover): só leitura do inventário local.

import { useCallback, useEffect, useMemo, useState } from 'react'
import type { InventoryItem, InventoryKind, SkillCli, McpItem, HookItem, RuleItem, ToolItem, PluginItem } from '@shared/ipc'

const KINDS: { kind: InventoryKind; label: string }[] = [
  { kind: 'mcps', label: 'MCPs' },
  { kind: 'hooks', label: 'Hooks' },
  { kind: 'rules', label: 'Rules' },
  { kind: 'tools', label: 'Tools' },
  { kind: 'plugins', label: 'Plugins' },
]

const CLI_LABEL: Record<SkillCli, string> = { claude: 'claude', codex: 'codex', gemini: 'gemini' }

function CliBadges({ cli }: { cli: SkillCli[] }) {
  return (
    <div className="flex flex-wrap gap-1">
      {cli.map((c) => (
        <span key={c} className="rounded bg-zinc-800 px-1 text-[10px] text-zinc-300">
          {CLI_LABEL[c]}
        </span>
      ))}
    </div>
  )
}

function matches(query: string, ...fields: string[]): boolean {
  if (!query) return true
  const q = query.toLowerCase()
  return fields.some((f) => f.toLowerCase().includes(q))
}

function McpTable({ items, query }: { items: McpItem[]; query: string }) {
  const filtered = items.filter((it) => matches(query, it.name))
  if (filtered.length === 0) return <EmptyRow />
  return (
    <table className="w-full text-left text-xs">
      <thead className="text-zinc-500">
        <tr><th className="px-3 py-1.5">nome</th><th className="px-3 py-1.5">CLI</th><th className="px-3 py-1.5">escopo</th></tr>
      </thead>
      <tbody>
        {filtered.map((it) => (
          <tr key={it.name} data-testid={`inv-mcp-${it.name}`} className="border-t border-zinc-800/60">
            <td className="px-3 py-1.5 text-zinc-100">{it.name}</td>
            <td className="px-3 py-1.5"><CliBadges cli={it.cli} /></td>
            <td className="px-3 py-1.5 text-zinc-400">{it.scope}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function HookTable({ items, query }: { items: HookItem[]; query: string }) {
  const filtered = items.filter((it) => matches(query, it.event, it.command))
  if (filtered.length === 0) return <EmptyRow />
  return (
    <table className="w-full text-left text-xs">
      <thead className="text-zinc-500">
        <tr><th className="px-3 py-1.5">evento</th><th className="px-3 py-1.5">comando</th><th className="px-3 py-1.5">CLI</th><th className="px-3 py-1.5">fonte</th></tr>
      </thead>
      <tbody>
        {filtered.map((it, i) => (
          <tr key={`${it.event}-${it.command}-${i}`} data-testid={`inv-hook-${it.event}-${i}`} className="border-t border-zinc-800/60">
            <td className="px-3 py-1.5 text-zinc-100">{it.event}</td>
            <td className="max-w-xs truncate px-3 py-1.5 text-zinc-300" title={it.command}>{it.command}</td>
            <td className="px-3 py-1.5"><CliBadges cli={it.cli} /></td>
            <td className="max-w-[10rem] truncate px-3 py-1.5 text-zinc-600" title={it.source}>{it.source}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function RuleTable({ items, query }: { items: RuleItem[]; query: string }) {
  const filtered = items.filter((it) => matches(query, it.sourceFile, it.cli))
  if (filtered.length === 0) return <EmptyRow />
  return (
    <table className="w-full text-left text-xs">
      <thead className="text-zinc-500">
        <tr><th className="px-3 py-1.5">fonte</th><th className="px-3 py-1.5">CLI</th><th className="px-3 py-1.5">escopo</th><th className="px-3 py-1.5">allow</th><th className="px-3 py-1.5">deny</th></tr>
      </thead>
      <tbody>
        {filtered.map((it, i) => (
          <tr key={`${it.sourceFile}-${i}`} data-testid={`inv-rule-${i}`} className="border-t border-zinc-800/60">
            <td className="max-w-[16rem] truncate px-3 py-1.5 text-zinc-300" title={it.sourceFile}>{it.sourceFile}</td>
            <td className="px-3 py-1.5"><CliBadges cli={[it.cli]} /></td>
            <td className="px-3 py-1.5 text-zinc-400">{it.scope}</td>
            <td className="px-3 py-1.5 text-emerald-400">{it.allow}</td>
            <td className="px-3 py-1.5 text-red-400">{it.deny}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function ToolTable({ items, query }: { items: ToolItem[]; query: string }) {
  const filtered = items.filter((it) => matches(query, it.name, it.description))
  if (filtered.length === 0) return <EmptyRow />
  return (
    <table className="w-full text-left text-xs">
      <thead className="text-zinc-500">
        <tr><th className="px-3 py-1.5">nome</th><th className="px-3 py-1.5">descrição</th><th className="px-3 py-1.5">CLI</th></tr>
      </thead>
      <tbody>
        {filtered.map((it) => (
          <tr key={it.name} data-testid={`inv-tool-${it.name}`} className="border-t border-zinc-800/60">
            <td className="px-3 py-1.5 text-zinc-100">{it.name}</td>
            <td className="px-3 py-1.5 text-zinc-400">{it.description}</td>
            <td className="px-3 py-1.5"><CliBadges cli={it.cli} /></td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function PluginTable({ items, query }: { items: PluginItem[]; query: string }) {
  const filtered = items.filter((it) => matches(query, it.name, it.description, it.group))
  if (filtered.length === 0) return <EmptyRow />
  return (
    <table className="w-full text-left text-xs">
      <thead className="text-zinc-500">
        <tr><th className="px-3 py-1.5">nome</th><th className="px-3 py-1.5">grupo</th><th className="px-3 py-1.5">descrição</th><th className="px-3 py-1.5">CLI</th></tr>
      </thead>
      <tbody>
        {filtered.map((it, i) => (
          <tr key={`${it.group}-${it.name}-${i}`} data-testid={`inv-plugin-${it.name}`} className="border-t border-zinc-800/60">
            <td className="px-3 py-1.5 text-zinc-100">{it.name}</td>
            <td className="px-3 py-1.5 text-zinc-400">{it.group}</td>
            <td className="px-3 py-1.5 text-zinc-400">{it.description}</td>
            <td className="px-3 py-1.5"><CliBadges cli={it.cli} /></td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function EmptyRow() {
  return <div className="px-3 py-4 text-center text-xs text-zinc-600" data-testid="catalog-inventory-empty">nenhum item</div>
}

export function CatalogPanel({ onClose, embedded }: { onClose: () => void; embedded?: boolean }) {
  const [kind, setKind] = useState<InventoryKind>('mcps')
  const [query, setQuery] = useState('')
  const [items, setItems] = useState<InventoryItem[]>([])
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async (k: InventoryKind) => {
    setError(null)
    try {
      const list = await window.term.invoke('catalog:inventory', { kind: k })
      setItems(list)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
      setItems([])
    }
  }, [])

  useEffect(() => { void load(kind) }, [kind, load])

  const mcps = useMemo(() => items.filter((i): i is McpItem => i.kind === 'mcp'), [items])
  const hooks = useMemo(() => items.filter((i): i is HookItem => i.kind === 'hook'), [items])
  const rules = useMemo(() => items.filter((i): i is RuleItem => i.kind === 'rule'), [items])
  const tools = useMemo(() => items.filter((i): i is ToolItem => i.kind === 'tool'), [items])
  const plugins = useMemo(() => items.filter((i): i is PluginItem => i.kind === 'plugin'), [items])

  const panel = (
      <div
        className={embedded ? 'flex h-full w-full flex-col text-sm' : 'flex h-[70vh] w-[48rem] flex-col rounded border border-zinc-700 bg-zinc-900 text-sm'}
        onClick={embedded ? undefined : (e) => e.stopPropagation()}
        data-testid="catalog-panel"
      >
        <div className="flex items-center gap-2 border-b border-zinc-800 px-3 py-2">
          <span className="font-medium">Catálogos</span>
          <span className="text-[11px] text-zinc-500">somente leitura</span>
          {!embedded && (
            <button type="button" onClick={onClose} className="ml-auto text-xs text-zinc-400 hover:text-zinc-200">
              fechar
            </button>
          )}
        </div>
        <div className="flex border-b border-zinc-800">
          {KINDS.map((k) => (
            <button
              key={k.kind}
              type="button"
              data-testid={`catalog-tab-${k.kind}`}
              onClick={() => setKind(k.kind)}
              className={`px-3 py-1.5 text-xs ${kind === k.kind ? 'border-b-2 border-sky-500 text-zinc-100' : 'text-zinc-500'}`}
            >
              {k.label}
            </button>
          ))}
        </div>
        <div className="border-b border-zinc-800 px-3 py-2">
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="buscar…"
            data-testid="catalog-inventory-search"
            className="w-full rounded bg-zinc-800 px-2 py-1 text-xs text-zinc-200"
          />
        </div>
        {error && <div className="px-3 py-1 text-[11px] text-red-400">{error}</div>}
        <div className="min-h-0 flex-1 overflow-y-auto" data-testid="catalog-inventory-results">
          {kind === 'mcps' && <McpTable items={mcps} query={query} />}
          {kind === 'hooks' && <HookTable items={hooks} query={query} />}
          {kind === 'rules' && <RuleTable items={rules} query={query} />}
          {kind === 'tools' && <ToolTable items={tools} query={query} />}
          {kind === 'plugins' && <PluginTable items={plugins} query={query} />}
        </div>
      </div>
  )

  if (embedded) return panel
  return (
    <div className="absolute inset-0 z-50 flex items-center justify-center bg-black/50" onClick={onClose}>
      {panel}
    </div>
  )
}
