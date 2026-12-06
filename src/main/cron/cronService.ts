// F8 §4.8 — agenda/dispara jobs de cron. Toda impureza injetada (pattern do
// DiscussionRunner): testável com driver/clock/deps fakes.
import type { CronDriver, CronHandle } from './cronDriver'
import type { CronStore } from './cronStore'
import type { RecipesStore } from '../recipes/recipesStore'
import { materializeIntake, type CronAction, type CronJob, type CronRun, type MissionStartInput } from '@shared/recipes'
import type { MissionStatus } from '@shared/missions'

export interface CronServiceDeps {
  store: Pick<CronStore, 'list' | 'get' | 'create' | 'update' | 'delete'>
  driver: CronDriver
  recipes: Pick<RecipesStore, 'get'>
  /** MissionRunner.start — componente NOVO desta fase (não existe na F2/F4; ver §3). */
  startMission: (input: MissionStartInput) => Promise<{ id: string }>
  /** missions.get(root, id)?.status — MissionStore da F2 (per-project, root como 1º arg). */
  missionStatus: (root: string, id: string) => MissionStatus | null
  currentProject: () => string | null
  isTrusted: (root: string) => boolean
  /** SEMPRE mostra (não usa o gate de foco do maybeNotify). */
  notifyFailure: (title: string, body: string) => void
  /** push 'cron:changed' — cada saída de fire() emite (autonomamente, sem passar pelo IPC). */
  onChanged?: () => void
  now?: () => number
}

function pad(n: number): string { return String(n).padStart(2, '0') }
function formatTimestamp(ts: number): string {
  const d = new Date(ts)
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

export class CronService {
  private handles = new Map<string, CronHandle>()
  private starting = new Set<string>()

  constructor(private deps: CronServiceDeps) {}

  private now(): number { return this.deps.now ? this.deps.now() : Date.now() }
  private emitChanged(): void { this.deps.onChanged?.() }

  /** Boot: agenda todos os jobs enabled do store. */
  start(): void {
    for (const job of this.deps.store.list()) {
      if (job.enabled) this.scheduleJob(job)
    }
  }

  private scheduleJob(job: CronJob): void {
    this.unschedule(job.id)
    const handle = this.deps.driver.schedule(job.schedule, () => {
      if (this.deps.store.get(job.id)?.enabled) {
        void this.fire(job.id).catch((error) => this.deps.notifyFailure('Maestro — agendamento falhou', String(error)))
      }
    })
    this.handles.set(job.id, handle)
  }

  private unschedule(id: string): void {
    const h = this.handles.get(id)
    if (h) {
      h.stop()
      this.handles.delete(id)
    }
  }

  create(input: { name: string; schedule: string; action: CronAction }): CronJob {
    if (!this.deps.driver.validate(input.schedule)) {
      throw new Error('expressão cron inválida (use 5 campos)')
    }
    if (input.action.kind === 'recipe' && !this.deps.recipes.get(input.action.recipeId)) {
      throw new Error('receita não encontrada')
    }
    const root = this.deps.currentProject()
    if (!root) throw new Error('nenhum projeto aberto')
    const job = this.deps.store.create({
      name: input.name,
      schedule: input.schedule,
      action: input.action,
      projectRoot: root,
      enabled: true,
    })
    this.scheduleJob(job)
    this.emitChanged()
    return job
  }

  list(): CronJob[] {
    return this.deps.store.list()
  }

  delete(id: string): boolean {
    this.unschedule(id)
    const removed = this.deps.store.delete(id)
    if (removed) this.emitChanged()
    return removed
  }

  setEnabled(id: string, enabled: boolean): CronJob {
    const job = this.deps.store.get(id)
    if (!job) throw new Error('agendamento não encontrado')
    this.deps.store.update(id, { enabled })
    const updated: CronJob = { ...job, enabled }
    if (enabled) this.scheduleJob(updated)
    else this.unschedule(id)
    this.emitChanged()
    return updated
  }

  /** Exposto p/ 'cron:runNow' e testes; é o corpo do callback agendado. */
  async fire(id: string): Promise<CronRun> {
    const job = this.deps.store.get(id)
    if (!job) throw new Error('agendamento não encontrado')
    if (this.starting.has(id)) return { at: this.now(), ok: false, skipped: 'overlap' }

    const finish = (run: CronRun): CronRun => {
      if (job.lastRun?.missionId && !run.missionId) run = { ...run, missionId: job.lastRun.missionId }
      this.deps.store.update(id, { lastRun: run })
      this.emitChanged()
      return run
    }

    if (this.deps.currentProject() !== job.projectRoot) {
      this.deps.notifyFailure('Maestro — agendamento falhou', `${job.name}: projeto não está aberto`)
      return finish({ at: this.now(), ok: false, skipped: 'project-closed' })
    }
    if (!this.deps.isTrusted(job.projectRoot)) {
      this.deps.notifyFailure('Maestro — agendamento falhou', `${job.name}: pasta não confiável`)
      return finish({ at: this.now(), ok: false, skipped: 'untrusted' })
    }
    if (job.lastRun?.missionId) {
      const status = this.deps.missionStatus(job.projectRoot, job.lastRun.missionId)
      if (status === 'running' || status === 'gate') {
        // registro apenas — overlap é comportamento esperado, não falha (sem notificação)
        return finish({ at: this.now(), ok: false, skipped: 'overlap' })
      }
    }
    this.starting.add(id)
    try {
      const input = this.resolveAction(job.action)
      const res = await this.deps.startMission(input)
      return finish({ at: this.now(), ok: true, missionId: res.id })
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e)
      this.deps.notifyFailure('Maestro — agendamento falhou', `${job.name}: ${message}`)
      return finish({ at: this.now(), ok: false, error: message })
    } finally {
      this.starting.delete(id)
    }
  }

  private resolveAction(action: CronAction): MissionStartInput {
    if (action.kind === 'mission') return action.missionInput
    const recipe = this.deps.recipes.get(action.recipeId)
    if (!recipe) throw new Error('receita não encontrada')
    const materialized = materializeIntake(recipe, action.intakeOverrides)
    if (!materialized.ok) throw new Error(`intake incompleto: ${materialized.missing.join(', ')}`)
    // Gates da receita têm canal próprio em MissionStartInput (não dobrados no intake, que
    // fica persistido em Mission.intake e aparece no TasksPanel/UI) — chegam ao agente pelo
    // briefing do orquestrador (MissionRunner.buildSquadBriefing / injeção free-mode).
    return {
      name: `${recipe.name} — ${formatTimestamp(this.now())}`,
      mode: recipe.mode,
      intake: materialized.intake,
      roster: recipe.roster,
      gates: recipe.gates,
    }
  }

  /** before-quit: para todos os handles (jobs continuam no disco). */
  stop(): void {
    for (const h of this.handles.values()) h.stop()
    this.handles.clear()
  }
}
