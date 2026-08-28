// F9 (Providers) — metadados de provider remoto (nome/baseUrl/models); a API key NUNCA
// entra aqui (fica cifrada via safeStorage, fora do configStore). Ver @shared/providers.
import type { RemoteProviderConfig } from './providers'
// Mídia — flags de habilitado por provider de geração (imagem/vídeo/voz); a key também
// NUNCA entra aqui (mesmo cofre safeStorage do KeyStore). Ver @shared/media.
import type { MediaProviderConfig, MediaProviderId } from './media'
// F8 (App schema+multi) — fontes do catálogo (MultiRegistry). Ver @shared/registries.
import type { RegistrySourceConfig } from './registries'
// F8 (Harness automático) — override do usuário da tabela tipo→harness (Settings, H6).
// import type: harnessTable.ts também importa type-only daqui (AgentRole/EffortLevel) — ciclo
// só em tipos, apagado na compilação, sem efeito em runtime.
import type { TaskType } from './taskTypes'
import type { HarnessEntryOverride } from './harnessTable'

// Ciclo de vida visível de um pane; vive aqui (não re-export do renderer) por
// ser usado pelo gridStore e por fases futuras (F2 referencia panes por status).
export type PaneStatus = 'starting' | 'working' | 'idle' | 'done' | 'error' | 'closing' | 'hibernated'

// Roles canônicos do agente (F3). Enforcement: flags no spawn + filtro de tools na Queen.
export type AgentRole = 'orchestrator' | 'executor' | 'scout' | 'reviewer'
// Escala de effort por invocação (decisão provisória: escala Overclock).
export type EffortLevel = 'minimal' | 'low' | 'medium' | 'high' | 'xhigh'

export interface PaneConfig {
  id: string
  name: string
  command: string
  args?: string[]
  cwd: string
  env?: Record<string, string>
  color?: string
  profileId?: string
  origin?: 'user' | 'project'
  projectRoot?: string
  parentId?: string
  autoRestart?: boolean
  hibernated?: boolean   // persiste; pane hibernado não respawna sozinho no boot
  missionId?: string     // missão F2; persiste em AppConfig.panes → restore no boot
  role?: AgentRole       // F3; persiste p/ restore recriar o pane com o mesmo role
  resumeId?: string      // id da sessão do CLI (claude) p/ retomar a conversa no restore (--resume)
}

// Shape stored in maestro.yml profiles and in globalProfiles. name defaults to the map key.
export interface ProfileEntry {
  name?: string
  command: string
  args?: string[]
  cwd?: string
  env?: Record<string, string>
  autoStart?: boolean
  color?: string
  disabled?: boolean
  autoRestart?: boolean
  yolo?: boolean   // inicia o CLI pulando todas as permissões/aprovações (flag por-CLI)
  discuss?: { argsTemplate: string[]; systemArgsTemplate?: string[]; stdin?: boolean; captureMode?: 'pipe' | 'pty'; timeoutMs?: number }
  role?: AgentRole
  model?: string          // id de modelo passado cru à CLI (claude --model, codex -m…)
  effort?: EffortLevel
  skills?: string[]       // registrado no schema; enforcement mecânico é F5
}

// Resolved profile presented to the renderer.
export interface Profile {
  id: string
  name: string
  command: string
  args: string[]
  cwd?: string
  env?: Record<string, string>
  autoStart: boolean
  color?: string
  disabled?: boolean
  autoRestart?: boolean
  yolo?: boolean
  role?: AgentRole
  model?: string
  effort?: EffortLevel
  skills?: string[]
  source: 'preset' | 'global' | 'project'
}

export interface TrustConfig { trustedFolders: string[]; deniedFolders: string[] }

export interface AppConfig {
  schemaVersion: number
  panes: PaneConfig[]
  // F7 §4.13: telemetry? opcional de propósito — configs já persistidos (schemaVersion ===
  // CURRENT_SCHEMA) voltam verbatim de ConfigStore.get() sem merge de defaults; leitura
  // sempre com `?? true` (undefined = ligado, só `false` explícito desliga).
  settings: {
    fontFamily: string; fontSize: number; scrollback: number; theme: 'system' | 'light' | 'dark'
    taskNotify: boolean; queenPort: number; registryUrl?: string; telemetry?: boolean
    // F9 (Config Geral): LLM padrão do orquestrador — default do maestro no MissionWizard
    // (modo squad) e default de model em agent_invoke quando a invocação não passa um. Ambos
    // opcionais de propósito — configs antigos não têm a chave (undefined = sem default, usa
    // o model do próprio agente/perfil).
    orchestratorModel?: string
    // provider padrão deliberadamente não persistido — a tela Providers (S4-B da pré-spec F9)
    // define os ids canônicos de CLI/API/local; adicionar a chave aqui só quando houver consumidor.
    // F9: desliga WebGL nos terminais + animações de fundo da UI (máquinas fracas/sem GPU).
    lowGpu?: boolean
    // F8 (Painel + badge): faixa fina de currentStep no rodapé do pane (PaneFrame) — liga por
    // padrão (undefined = ligado, mesma convenção de telemetry acima); quem achar ruidoso desliga.
    showStepBar?: boolean
    // F9 (Providers): metadados dos providers remotos/API (sem key — ver comentário acima).
    remoteProviders?: RemoteProviderConfig[]
    // Mídia: flag de habilitado por provider de geração — sem key (ver comentário acima).
    mediaProviders?: Partial<Record<MediaProviderId, MediaProviderConfig>>
    // F8 (App schema+multi) — fontes do catálogo (MultiRegistry). Ausente/vazio = usa o
    // singular registryUrl acima (ver registriesConfig.effectiveRegistrySources).
    registries?: RegistrySourceConfig[]
    // F8 (Harness automático) — tier abstrato ('barato'|'medio'|'forte') → id de modelo
    // concreto, por CLI (chave = kind(command), mesma função de renderer/cli/harness.ts).
    // Aditivo: ausente → tier não força model nenhum, cadeia atual (invocação → profile →
    // orchestratorModel → default do CLI) fica idêntica. Ver @shared/harnessTable.
    modelTiers?: Partial<Record<string, Partial<Record<'barato' | 'medio' | 'forte', string>>>>
    // F8 (Harness automático) — liga a classificação automática de tarefa (§4 do design) e
    // escolhe o classificador. Aditivo, default desligado/heurística: comportamento atual
    // idêntico enquanto ausente. 'llm' só é consultado quando a heurística tem baixa
    // confiança (ver @shared/classifyWithLlm no main).
    autoHarness?: { enabled?: boolean; classifier?: 'heuristica' | 'llm' }
    // F8 (Harness automático) — override do usuário da tabela tipo→harness, editado no painel
    // Settings (H6). Aditivo/parcial: type ausente ou campo ausente = usa o builtin (ver
    // harnessTable.effectiveHarness, merge raso campo a campo).
    harnessOverride?: Partial<Record<TaskType, HarnessEntryOverride>>
  }
  globalProfiles: Record<string, ProfileEntry>
  recentProjects: string[]
  currentProject: string | null
  trust: TrustConfig
  queenToken?: string   // token estável e persistido da Queen (gerado uma vez); main-only
}

export const DEFAULT_CONFIG: AppConfig = {
  schemaVersion: 3,
  panes: [],
  // theme dark: cockpit + terminal alinhados; Claude Code mantém TUI escura com cores ANSI.
  settings: { fontFamily: 'JetBrains Mono, monospace', fontSize: 13, scrollback: 5000, theme: 'dark', taskNotify: true, queenPort: 4517, telemetry: true },
  globalProfiles: {},
  recentProjects: [],
  currentProject: null,
  trust: { trustedFolders: [], deniedFolders: [] },
}

// Patch aceito por config:set / ConfigStore.set — settings pode ser parcial (merge no store).
export type ConfigPatch = Partial<Omit<AppConfig, 'settings'>> & { settings?: Partial<AppConfig['settings']> }

export type ConfigProblem =
  | { kind: 'syntax'; line: number; col: number; message: string }
  | { kind: 'schema'; path: string; message: string }
