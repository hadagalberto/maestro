import type { AppConfig, PaneConfig, Profile, ConfigProblem, ProfileEntry, ConfigPatch, AgentRole } from './types'
import type { Discussion, DiscussionEvent, TemplateKind } from './discussion/types'
import type { QueenInfo, Handoff } from './queen'
import type { GitStatus, GitResult, PrResult } from './git'
import type { SearchFileResult, SearchOptions, FileContent } from './files'
import type { Pin } from './pins'
import type { MemoryFact } from './memory'
import type { Mission, MissionMode, MissionStatus, MissionTask, MissionView, MissionRosterEntry } from './missions'
import type { SkillInfo, SkillCli, CatalogSearchResult, CatalogItemType } from './skills'
import type { TelemetrySnapshot } from './telemetry'
import type { Recipe, RecipeInput, CronJob, CronAction, CronRun } from './recipes'
import type { InventoryKind, InventoryItem } from './inventory'
import type { CliDetection, RemoteProviderView, RemoteProviderInput } from './providers'
import type { MediaProviderId, MediaProviderView } from './media'
import type { TokenUsageFilter, TokenUsageQueryResult, ActivityFilter, ActivityRow } from './history'
import type { RegistrySourceConfig } from './registries'
import type { StatusSnapshot } from './status'

export interface ProjectState {
  currentProject: string | null
  recentProjects: string[]
  trusted: boolean
  profiles: Profile[]
  problems: ConfigProblem[]
  hasMaestroFile: boolean
  defaultProfile: string | null   // id validado contra os profiles mergeados (null se ausente/inválido)
}

export interface IpcRequest {
  'pty:create': { args: { id: string; command: string; args?: string[]; cwd: string; env?: Record<string,string>; cols: number; rows: number; origin?: 'user'|'project'; projectRoot?: string; name?: string; parentId?: string; role?: AgentRole; profileId?: string }; result: void }
  'pty:write':  { args: { id: string; data: string }; result: void }
  'pty:resize': { args: { id: string; cols: number; rows: number }; result: void }
  'pty:kill':   { args: { id: string; keepScrollback?: boolean }; result: void }
  'config:get': { args: undefined; result: AppConfig }
  'config:set': { args: { patch: ConfigPatch }; result: void }
  'scrollback:save': { args: { id: string; data: string }; result: void }
  'scrollback:load': { args: { id: string }; result: string | null }
  'shell:openExternal': { args: { url: string }; result: void }
  'project:open': { args: undefined; result: ProjectState | null }      // dialog; null if cancelled
  'project:openPath': { args: { path: string }; result: ProjectState }
  'project:state': { args: undefined; result: ProjectState }
  'profiles:setGlobal': { args: { profiles: Record<string, ProfileEntry> }; result: ProjectState }
  'profiles:getGlobal': { args: undefined; result: Record<string, ProfileEntry> }
  'maestro:scaffold': { args: { path: string }; result: ProjectState }
  'trust:get': { args: { path: string }; result: boolean }
  'trust:grant': { args: { path: string }; result: ProjectState }
  'trust:grantParent': { args: { path: string }; result: ProjectState }
  'trust:revoke': { args: { path: string }; result: ProjectState }
  'discussion:start': { args: { topic: string; templateKind: TemplateKind; orchestratorProfileId: string; participantProfileIds: string[]; autonomous: boolean }; result: { id: string } }
  'discussion:list': { args: undefined; result: Discussion[] }
  'discussion:get': { args: { id: string }; result: Discussion | null }
  'discussion:abort': { args: { id: string }; result: void }
  'discussion:delete': { args: { id: string }; result: void }
  'discussion:approve': { args: { id: string; approve: boolean }; result: void }
  'queen:info': { args: undefined; result: QueenInfo }
  'git:status': { args: undefined; result: GitStatus }
  'git:diff': { args: { file: string; staged: boolean }; result: string }
  'git:stage': { args: { file: string }; result: GitResult }
  'git:unstage': { args: { file: string }; result: GitResult }
  'git:commit': { args: { message: string }; result: GitResult }
  'git:push': { args: undefined; result: GitResult }
  'git:createPR': { args: { title: string; body: string }; result: PrResult }
  'git:suggestCommit': { args: undefined; result: { message: string } }
  'files:list': { args: undefined; result: string[] }
  'files:search': { args: { query: string; opts: SearchOptions }; result: SearchFileResult[] }
  'files:read': { args: { path: string }; result: FileContent }
  'pins:list': { args: undefined; result: Pin[] }
  'pins:create': { args: { text: string; terminalId?: string }; result: Pin[] }
  'pins:update': { args: { id: string; text: string }; result: Pin[] }
  'pins:setDone': { args: { id: string; done: boolean }; result: Pin[] }
  'pins:delete': { args: { id: string }; result: Pin[] }
  'memory:list':   { args: undefined; result: MemoryFact[] }
  'memory:write':  { args: { text: string; tags?: string[] }; result: MemoryFact[] }   // author fixado em 'user' no main
  'memory:delete': { args: { id: string }; result: MemoryFact[] }
  'notes:get': { args: undefined; result: string }
  'notes:set': { args: { notes: string }; result: void }
  'notes:append': { args: { chunk: string }; result: void }
  'app:notify': { args: { title: string; body: string; paneId?: string }; result: void }
  'mission:create': {
    args: { name: string; mode: MissionMode; intake: string; useWorktree: boolean; roster?: MissionRosterEntry[]; maestroProfileId?: string }
    result: { ok: true; mission: Mission } | { ok: false; message: string }
  }
  'mission:list': { args: undefined; result: MissionView[] }
  'mission:setStatus': { args: { id: string; status: MissionStatus }; result: MissionView[] }
  'mission:archive': {
    args: { id: string; force?: boolean }
    result: { ok: true; paneIds: string[] } | { ok: false; message: string }
  }
  'mission:attachPane': { args: { missionId: string; paneId: string }; result: void }
  // F4 §4.11 — decisão humana do gate; acorda o maestro via wake com o veredito.
  'mission:gate': { args: { id: string; approve: boolean; note?: string }; result: void }
  // F4 §4.12 — injeta preâmbulo/intake no PTY do maestro após o spawn (wizard squad).
  'mission:injectBriefing': { args: { paneId: string; briefing: string }; result: void }
  'tasks:list': { args: { missionId?: string }; result: MissionTask[] }
  // F4 — feed de handoffs no TasksPanel.
  'handoffs:list': { args: { missionId?: string; limit?: number }; result: Handoff[] }
  // F5 §4.3 — skills instaladas + catálogo (marketplace OSS).
  'skills:scan': { args: undefined; result: SkillInfo[] }
  'skills:uninstall': { args: { id: string; cli: SkillCli }; result: SkillInfo[] }
  'catalog:search': { args: { query: string; cli?: SkillCli }; result: { items: CatalogSearchResult[]; stale: boolean } }
  'catalog:install': { args: { id: string; cli: SkillCli }; result: { ok: boolean; message?: string; skills: SkillInfo[] } }
  'catalog:refresh': { args: undefined; result: { ok: boolean; stale: boolean } }
  // core (Packs) — uninstall de agent/hook pela UI (SkillsPanel); skill continua via skills:uninstall.
  'catalog:uninstall': { args: { id: string; type: CatalogItemType; cli: SkillCli }; result: { ok: boolean; message?: string } }
  // F7 §4.12 — hidratação inicial; atualizações ao vivo chegam pelo push 'telemetry:changed'.
  'telemetry:get': { args: undefined; result: TelemetrySnapshot }
  // F8 §4.4 — receitas (presets de missão) + cron (agendamento recorrente).
  'recipes:list':   { args: undefined; result: Recipe[] }                       // builtins ⊕ salvas
  'recipes:save':   { args: { recipe: RecipeInput }; result: Recipe[] }
  'recipes:delete': { args: { id: string }; result: Recipe[] }
  'cron:list':      { args: undefined; result: CronJob[] }
  'cron:create':    { args: { name: string; schedule: string; action: CronAction }; result: CronJob[] }
  'cron:delete':    { args: { id: string }; result: CronJob[] }
  'cron:setEnabled':{ args: { id: string; enabled: boolean }; result: CronJob[] }
  'cron:runNow':    { args: { id: string }; result: CronRun }
  // Catálogos READ-ONLY (molde CATALOG do Overclock) — inventário por CLI de MCPs/Hooks/
  // Rules/Tools/Plugins. Sem mutação: só leitura do FS local, nunca instala/edita.
  'catalog:inventory': { args: { kind: InventoryKind }; result: InventoryItem[] }
  // F8 (App schema+multi) — fontes do catálogo (MultiRegistry), aba Fontes do
  // MarketplacePanel. add devolve {ok,message} (erro esperado); remove/toggle rejeitam a
  // Promise em erro (guard "mantenha ao menos 1 fonte habilitada" etc.).
  'registries:list':   { args: undefined; result: RegistrySourceConfig[] }
  'registries:add':    { args: { name: string; url: string }; result: { ok: boolean; message?: string; registries: RegistrySourceConfig[] } }
  'registries:remove': { args: { id: string }; result: RegistrySourceConfig[] }
  'registries:toggle': { args: { id: string; enabled: boolean }; result: RegistrySourceConfig[] }
  // F9 — Providers (molde do Overclock): CLIs detectados no PATH + providers remotos/API.
  // A key nunca volta pro renderer — só o flag hasKey em RemoteProviderView.
  'providers:detectClis':  { args: undefined; result: CliDetection[] }
  'providers:listRemote':  { args: undefined; result: RemoteProviderView[] }
  'providers:addRemote':   { args: RemoteProviderInput; result: RemoteProviderView[] }
  'providers:removeRemote': { args: { id: string }; result: RemoteProviderView[] }
  'providers:setKey':      { args: { id: string; key: string }; result: RemoteProviderView[] }
  'providers:clearKey':    { args: { id: string }; result: RemoteProviderView[] }
  'providers:testRemote':  { args: { id: string }; result: { ok: boolean; message?: string } }
  // Mídia — geração de imagem/vídeo/voz (molde Providers): a key nunca volta pro renderer,
  // só o flag hasKey em MediaProviderView.
  'media:listProviders':  { args: undefined; result: MediaProviderView[] }
  'media:setEnabled':     { args: { id: MediaProviderId; enabled: boolean }; result: MediaProviderView[] }
  'media:setKey':         { args: { id: MediaProviderId; key: string }; result: MediaProviderView[] }
  'media:clearKey':       { args: { id: MediaProviderId }; result: MediaProviderView[] }
  // HISTÓRICO — persistência de custo/tokens (JSONL, ver main/history/jsonlStore.ts) + log de
  // atividade. tokenUsage devolve `rows` (MRU, respeitando filter.limit) + `summary`
  // (agregado por missão/agente/modelo/dia sobre o conjunto filtrado INTEIRO, sem `limit`).
  'history:tokenUsage': { args: TokenUsageFilter; result: TokenUsageQueryResult }
  'history:activity':   { args: ActivityFilter; result: ActivityRow[] }
  // F8 — StatusService (cockpit de orquestração): hidratação inicial; atualizações ao vivo
  // chegam pelo push 'status:changed' (debounced ~500ms, mesmo molde de telemetry:changed).
  'status:get': { args: undefined; result: StatusSnapshot }
}
export type IpcChannel = keyof IpcRequest

export interface IpcEventPayloads {
  'pty:data': { data: string }
  'pty:exit': { code: number; reason?: string }
}
export const ptyDataChannel = (id: string) => `pty:data:${id}` as const
export const ptyExitChannel = (id: string) => `pty:exit:${id}` as const

// app-wide push events (main -> renderer), fixed channel names
export type AppEvent = 'project:changed'
export interface AppEventPayloads { 'project:changed': ProjectState }

export const TRUST_REQUIRED = 'TRUST_REQUIRED'

export const discussionEventChannel = (id: string) => `discussion:event:${id}` as const
export interface IpcEventById { 'discussion:event': DiscussionEvent }

export type { AppConfig, PaneConfig, Profile, ConfigProblem, ProfileEntry }
export type { Discussion, DiscussionEvent, TemplateKind }
export type { QueenInfo } from './queen'
export type { GitStatus, GitFile, GitResult, PrResult } from './git'
export type { SearchFileResult, SearchMatch, SearchOptions, FileContent } from './files'
export type { Pin, PinsData } from './pins'
export type { MemoryFact, MemoryData } from './memory'
export type { Mission, MissionMode, MissionStatus, MissionTask, MissionView, MissionsData } from './missions'
export type { Handoff, HandoffFrom } from './queen'
export type { SkillInfo, SkillCli, SkillScope, SkillPresence, CatalogItem, CatalogItemType, CatalogIndex, CatalogSearchResult } from './skills'
export { catalogItemType } from './skills'
export type { TelemetrySource, PaneTelemetry, TelemetrySnapshot } from './telemetry'
export type { Recipe, RecipeInput, RecipeRosterEntry, RecipeIntakeField, RecipeGate, CronJob, CronAction, CronRun, CronSkipReason, MissionStartInput } from './recipes'
export type { InventoryKind, InventoryItem, McpItem, HookItem, RuleItem, RuleEntry, ToolItem, PluginItem } from './inventory'
export type { CliId, CliDetection, RemoteProviderConfig, RemoteProviderView, RemoteProviderInput } from './providers'
export { KNOWN_CLIS, CLI_MODELS } from './providers'
export type { MediaModality, MediaProviderId, MediaProviderMeta, MediaProviderConfig, MediaProviderView } from './media'
export { MEDIA_PROVIDER_IDS, MEDIA_PROVIDER_META } from './media'
export type { TokenUsageRow, TokenUsageFilter, TokenUsageByBucket, TokenUsageSummary, TokenUsageQueryResult, ActivityRow, ActivityFilter, ActivityCategory, ActivityLevel } from './history'
export type { RegistrySourceConfig } from './registries'
export type { StatusSnapshot, MissionStatusView, PaneStatusView, PaneProgress } from './status'

// `pins:changed` / `missions:changed` / `handoffs:changed` / `skills:changed` /
// `memory:changed` are raw push channels (main -> renderer, no payload) subscribed via
// dedicated preload methods (onPinsChanged / onMissionsChanged / onHandoffsChanged /
// onSkillsChanged / onMemoryChanged) — same pattern as `pins:changed`.
// `telemetry:changed` (F7) segue o MESMO padrão raw-push, mas COM payload (TelemetrySnapshot)
// — subscrito via preload.onTelemetryChanged, análogo a onDiscussionEvent (também com payload).
// `recipes:changed` / `cron:changed` (F8) seguem o padrão raw-push de `pins:changed`
// (onRecipesChanged / onCronChanged no preload).
// `history:changed` (HISTÓRICO) segue o MESMO padrão raw-push de `pins:changed` (sem payload)
// — disparado a cada gravação em TokenUsageStore/ActivityLog; subscrito via
// preload.onHistoryChanged.
// `status:changed` (F8 — StatusService) segue o MESMO padrão raw-push COM payload de
// `telemetry:changed` (StatusSnapshot), mas debounced ~500ms no main (statusService.ts) —
// subscrito via preload.onStatusChanged.
