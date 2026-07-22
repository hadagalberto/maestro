export type MissionMode = 'free' | 'squad'
export type MissionStatus = 'draft' | 'running' | 'gate' | 'done' | 'archived'

export interface Mission {
  id: string            // randomUUID
  name: string
  mode: MissionMode
  status: MissionStatus
  intake: string        // briefing digitado no wizard
  paneIds: string[]
  worktreePath?: string // ausente = missão na pasta do projeto
  createdAt: number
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
}

export interface MissionsData {
  missions: Mission[]
  tasks: MissionTask[]
}
