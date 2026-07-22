import ElectronStore from 'electron-store'
import { randomUUID } from 'node:crypto'
import type { CronJob } from '@shared/recipes'

const Store = (ElectronStore as unknown as { default?: typeof ElectronStore }).default ?? ElectronStore

export const CRON_CAP = 20

export class CronStore {
  private store = new Store<{ jobs: CronJob[] }>({ name: 'maestro-cron' })

  list(): CronJob[] {
    return this.store.get('jobs') ?? []
  }

  get(id: string): CronJob | null {
    return this.list().find((j) => j.id === id) ?? null
  }

  create(j: Omit<CronJob, 'id' | 'createdAt'>): CronJob {
    const jobs = this.list()
    if (jobs.length >= CRON_CAP) throw new Error('limite de 20 agendamentos')
    const job: CronJob = { ...j, id: randomUUID(), createdAt: Date.now() }
    this.store.set('jobs', [...jobs, job])
    return job
  }

  update(id: string, patch: Partial<Pick<CronJob, 'enabled' | 'lastRun'>>): void {
    const jobs = this.list().map((j) => (j.id === id ? { ...j, ...patch } : j))
    this.store.set('jobs', jobs)
  }

  delete(id: string): boolean {
    const jobs = this.list()
    const next = jobs.filter((j) => j.id !== id)
    if (next.length === jobs.length) return false
    this.store.set('jobs', next)
    return true
  }
}
