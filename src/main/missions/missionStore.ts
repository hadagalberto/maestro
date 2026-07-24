import ElectronStore from 'electron-store'
import { randomUUID } from 'node:crypto'
import type {
  Mission,
  MissionMode,
  MissionRosterEntry,
  MissionStatus,
  MissionTask,
  MissionsData,
  TaskState,
} from '@shared/missions'

const Store = (ElectronStore as unknown as { default?: typeof ElectronStore }).default ?? ElectronStore

export const MISSION_CAP = 200
export const TASK_CAP = 1000

const empty = (): MissionsData => ({ missions: [], tasks: [] })

export class MissionStore {
  private store = new Store<{ byProject: Record<string, MissionsData> }>({ name: 'maestro-missions' })

  private all(): Record<string, MissionsData> {
    return this.store.get('byProject') ?? {}
  }

  private data(root: string): MissionsData {
    return this.all()[root] ?? empty()
  }

  private save(root: string, d: MissionsData): void {
    const all = this.all()
    all[root] = d
    this.store.set('byProject', all)
  }

  list(root: string): Mission[] {
    return this.data(root).missions
  }

  get(root: string, id: string): Mission | null {
    return this.list(root).find((m) => m.id === id) ?? null
  }

  create(
    root: string,
    a: { id?: string; name: string; mode: MissionMode; intake: string; worktreePath?: string; roster?: MissionRosterEntry[]; maestroProfileId?: string },
  ): Mission {
    const d = this.data(root)
    let missions = [...d.missions]

    if (missions.length >= MISSION_CAP) {
      const active = missions.filter((m) => m.status !== 'archived').length
      if (active >= MISSION_CAP) {
        throw new Error('arquive missões antigas')
      }
      // Descarta as arquivadas mais antigas até liberar espaço para a nova
      let needDrop = missions.length - MISSION_CAP + 1
      missions = missions.filter((m) => {
        if (needDrop > 0 && m.status === 'archived') {
          needDrop--
          return false
        }
        return true
      })
    }

    const mission: Mission = {
      id: a.id ?? randomUUID(),
      name: a.name,
      mode: a.mode,
      status: 'draft',
      intake: a.intake,
      paneIds: [],
      worktreePath: a.worktreePath,
      createdAt: Date.now(),
      ...(a.roster && a.roster.length ? { roster: a.roster } : {}),
      ...(a.maestroProfileId ? { maestroProfileId: a.maestroProfileId } : {}),
    }
    this.save(root, { ...d, missions: [...missions, mission] })
    return mission
  }

  /** Ao entrar em 'gate' grava o motivo; ao sair de 'gate' limpa gateReason. */
  setStatus(root: string, id: string, status: MissionStatus, reason?: string): Mission | null {
    const d = this.data(root)
    const idx = d.missions.findIndex((m) => m.id === id)
    if (idx < 0) return null
    const prev = d.missions[idx]
    const gateReason = status === 'gate' ? (reason ?? prev.gateReason) : undefined
    const updated: Mission = { ...prev, status, gateReason }
    const missions = d.missions.map((m, i) => (i === idx ? updated : m))
    this.save(root, { ...d, missions })
    return updated
  }

  attachPane(root: string, missionId: string, paneId: string): void {
    const d = this.data(root)
    const missions = d.missions.map((m) => {
      if (m.id !== missionId) return m
      const paneIds = m.paneIds.includes(paneId) ? m.paneIds : [...m.paneIds, paneId]
      const status: MissionStatus = m.status === 'draft' ? 'running' : m.status
      return { ...m, paneIds, status }
    })
    this.save(root, { ...d, missions })
  }

  /** Varre TODOS os roots — paneId é UUID global (troca de projeto, §4.6). */
  detachPane(paneId: string): void {
    const all = this.all()
    let dirty = false
    for (const root of Object.keys(all)) {
      const d = all[root]
      let changed = false
      const missions = d.missions.map((m) => {
        if (!m.paneIds.includes(paneId)) return m
        changed = true
        return { ...m, paneIds: m.paneIds.filter((id) => id !== paneId) }
      })
      if (changed) {
        all[root] = { ...d, missions }
        dirty = true
      }
    }
    if (dirty) this.store.set('byProject', all)
  }

  createTask(
    root: string,
    a: { missionId: string; titulo: string; autor: string; paneId?: string },
  ): MissionTask | null {
    const d = this.data(root)
    const mission = d.missions.find((m) => m.id === a.missionId)
    if (!mission || mission.status === 'archived') return null
    const now = Date.now()
    const task: MissionTask = {
      id: randomUUID(),
      titulo: a.titulo,
      estado: 'todo',
      autor: a.autor,
      missionId: a.missionId,
      createdAt: now,
      updatedAt: now,
      ...(a.paneId ? { paneId: a.paneId } : {}),
    }
    this.save(root, { ...d, tasks: [...d.tasks, task].slice(-TASK_CAP) })
    return task
  }

  updateTask(
    root: string,
    id: string,
    patch: { titulo?: string; estado?: TaskState; paneId?: string },
  ): MissionTask | null {
    const d = this.data(root)
    const idx = d.tasks.findIndex((t) => t.id === id)
    if (idx < 0) return null
    const prev = d.tasks[idx]
    const updated: MissionTask = {
      ...prev,
      titulo: patch.titulo ?? prev.titulo,
      estado: patch.estado ?? prev.estado,
      paneId: patch.paneId ?? prev.paneId,
      updatedAt: Date.now(),
    }
    const tasks = d.tasks.map((t, i) => (i === idx ? updated : t))
    this.save(root, { ...d, tasks })
    return updated
  }

  listTasks(root: string, missionId?: string): MissionTask[] {
    const tasks = this.data(root).tasks
    return missionId ? tasks.filter((t) => t.missionId === missionId) : tasks
  }
}
