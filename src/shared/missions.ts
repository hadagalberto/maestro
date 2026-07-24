import type { AgentRole } from './types'

export type MissionMode = 'free' | 'squad'
export type MissionStatus = 'draft' | 'running' | 'gate' | 'done' | 'archived'

/** Entrada do roster de uma missão squad (F4 §4.12) — nome do agente + perfil + role. */
export interface MissionRosterEntry {
  agent: string       // nome invocável via agent_invoke
  profileId: string
  role: AgentRole
}

export interface Mission {
  id: string            // randomUUID
  name: string
  mode: MissionMode
  status: MissionStatus
  intake: string        // briefing digitado no wizard
  paneIds: string[]
  worktreePath?: string // ausente = missão na pasta do projeto
  createdAt: number
  roster?: MissionRosterEntry[]   // F4 — squad: agentes invocáveis pelo maestro
  maestroProfileId?: string       // squad: perfil do orquestrador — permite relançar o maestro
  gateReason?: string             // F4 — motivo do último gate solicitado pelo maestro
  // F5 §4.13 — decisão provisória: extensão aditiva para o skillsAugment interseccionar
  // com ProfileEntry.skills. undefined/ausente = missão não restringe (universo); nenhuma
  // superfície escreve este campo ainda (fica para a UI/wizard de missão restringir skills).
  allowedSkills?: string[]
}

// visão computada (não persistida) devolvida por mission:list
export type MissionView = Mission & { worktreeMissing?: boolean }

export type TaskState = 'todo' | 'doing' | 'done'

export interface MissionTask {
  id: string
  titulo: string
  estado: TaskState
  autor: string         // nome/terminal id do agente que criou
  missionId: string
  createdAt: number
  updatedAt: number
  // F8 (StatusService) — extensão ADITIVA: pane que está executando esta task, quando o
  // agente reporta progresso do próprio pane (task_create/task_update aceitam paneId
  // opcional). undefined/ausente = task não atribuída a um pane específico (comportamento
  // pré-existente, sem mudança). É isso que dá o "3/15" fiel por pane no StatusSnapshot.
  paneId?: string
}

export interface MissionsData {
  missions: Mission[]
  tasks: MissionTask[]
}
