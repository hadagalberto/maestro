// Catálogos READ-ONLY (molde CATALOG do Overclock: MCPs, Hooks, Rules, Tools, Plugins).
// Inventário genérico por CLI — reusa SkillCli/SkillScope (mesmos conceitos do F5).
// `kind` é um discriminante aditivo (não pedido pela spec, mas inofensivo) que permite ao
// renderer estreitar o tipo sem depender da aba ativa.

import type { SkillCli, SkillScope } from './skills'

export type InventoryKind = 'mcps' | 'hooks' | 'rules' | 'tools' | 'plugins'

export interface McpItem {
  kind: 'mcp'
  name: string
  cli: SkillCli[]
  scope: SkillScope
}

export interface HookItem {
  kind: 'hook'
  event: string
  command: string
  source: string        // caminho do arquivo de onde o hook foi lido
  cli: SkillCli[]
  timeoutMs?: number
}

export interface RuleEntry {
  type: 'allow' | 'deny'
  pattern: string
}

export interface RuleItem {
  kind: 'rule'
  sourceFile: string
  allow: number
  deny: number
  cli: SkillCli
  scope: SkillScope
  entries: RuleEntry[]
}

export interface ToolItem {
  kind: 'tool'
  name: string
  description: string
  cli: SkillCli[]
}

export interface PluginItem {
  kind: 'plugin'
  name: string
  description: string
  group: string          // fonte/marketplace agrupador
  cli: SkillCli[]
}

export type InventoryItem = McpItem | HookItem | RuleItem | ToolItem | PluginItem
