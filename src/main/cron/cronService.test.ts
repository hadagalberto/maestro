import { describe, it, expect, vi, beforeEach } from 'vitest'
import { CronService, type CronServiceDeps } from './cronService'
import type { CronDriver, CronHandle } from './cronDriver'
import type { CronJob } from '@shared/recipes'
import type { Recipe } from '@shared/recipes'

const recipeR1: Recipe = {
  id: 'r1',
  name: 'Cotação',
  mode: 'squad',
  roster: [{ role: 'orchestrator', profileHint: 'claude' }],
  intake: [{ id: 'x', label: 'X', value: 'v' }],
  gates: [{ id: 'g1', label: 'Aprovar X' }],
  createdAt: 1,
  updatedAt: 1,
}

function fakeStore() {
  const jobs: CronJob[] = []
  let seq = 0
  return {
    list: () => jobs,
    get: (id: string) => jobs.find((j) => j.id === id) ?? null,
    create: (j: Omit<CronJob, 'id' | 'createdAt'>) => {
      const job: CronJob = { ...j, id: `job-${++seq}`, createdAt: 0 }
      jobs.push(job)
      return job
    },
    update: (id: string, patch: Partial<Pick<CronJob, 'enabled' | 'lastRun'>>) => {
      const idx = jobs.findIndex((j) => j.id === id)
      if (idx >= 0) jobs[idx] = { ...jobs[idx], ...patch }
    },
    delete: (id: string) => {
      const idx = jobs.findIndex((j) => j.id === id)
      if (idx < 0) return false
      jobs.splice(idx, 1)
      return true
    },
  }
}

function fakeDriver(validate: (expr: string) => boolean = () => true) {
  const calls: { expr: string; fn: () => void; stop: ReturnType<typeof vi.fn> }[] = []
  const driver: CronDriver = {
    validate,
    schedule(expr: string, fn: () => void): CronHandle {
      const stop = vi.fn()
      calls.push({ expr, fn, stop })
      return { stop }
    },
  }
  return { driver, calls }
}

function makeDeps(over: Partial<CronServiceDeps> = {}) {
  const store = fakeStore()
  const { driver, calls } = fakeDriver()
  const notifyFailure = vi.fn()
  const onChanged = vi.fn()
  const startMission = vi.fn().mockResolvedValue({ id: 'mission-1' })
  const deps: CronServiceDeps = {
    store,
    driver,
    recipes: { get: (id: string) => (id === 'r1' ? recipeR1 : null) },
    startMission,
    missionStatus: () => null,
    currentProject: () => '/proj',
    isTrusted: () => true,
    notifyFailure,
    onChanged,
    now: () => 1000,
    ...over,
  }
  return { deps, store, driver, calls, notifyFailure, onChanged, startMission }
}

describe('CronService', () => {
  it('ignores a queued callback for a job that has just been deleted', () => {
    const { deps, store, calls, startMission } = makeDeps()
    const job = store.create({ name: 'x', schedule: '0 7 * * *', action: { kind: 'recipe', recipeId: 'r1' }, projectRoot: '/proj', enabled: true })
    const service = new CronService(deps)
    service.start()
    service.delete(job.id)
    calls[0].fn()
    expect(startMission).not.toHaveBeenCalled()
  })
  it('start() agenda só os jobs enabled', () => {
    const { deps, store, calls } = makeDeps()
    store.create({ name: 'on', schedule: '0 7 * * *', action: { kind: 'recipe', recipeId: 'r1' }, projectRoot: '/proj', enabled: true })
    store.create({ name: 'off', schedule: '0 8 * * *', action: { kind: 'recipe', recipeId: 'r1' }, projectRoot: '/proj', enabled: false })
    const service = new CronService(deps)
    service.start()
    expect(calls).toHaveLength(1)
    expect(calls[0].expr).toBe('0 7 * * *')
  })

  it('create() valida a expressão (5 campos) e rejeita inválida', () => {
    const { deps } = makeDeps({ driver: fakeDriver(() => false).driver })
    const service = new CronService(deps)
    expect(() => service.create({ name: 'x', schedule: 'bogus', action: { kind: 'recipe', recipeId: 'r1' } }))
      .toThrow(/expressão cron inválida/)
  })

  it('create() rejeita recipeId inexistente', () => {
    const { deps } = makeDeps()
    const service = new CronService(deps)
    expect(() => service.create({ name: 'x', schedule: '0 7 * * *', action: { kind: 'recipe', recipeId: 'ghost' } }))
      .toThrow(/receita não encontrada/)
  })

  it('create() sem projeto aberto lança erro', () => {
    const { deps } = makeDeps({ currentProject: () => null })
    const service = new CronService(deps)
    expect(() => service.create({ name: 'x', schedule: '0 7 * * *', action: { kind: 'recipe', recipeId: 'r1' } }))
      .toThrow(/nenhum projeto aberto/)
  })

  it('create() captura projectRoot e agenda no driver', () => {
    const { deps, calls } = makeDeps()
    const service = new CronService(deps)
    const job = service.create({ name: 'x', schedule: '0 7 * * *', action: { kind: 'recipe', recipeId: 'r1' } })
    expect(job.projectRoot).toBe('/proj')
    expect(job.enabled).toBe(true)
    expect(calls).toHaveLength(1)
  })

  // --- fire(): 6 cenários ---

  it('fire feliz: startMission resolve → lastRun ok com missionId, sem notifyFailure', async () => {
    const { deps, store, notifyFailure, startMission, onChanged } = makeDeps()
    const job = store.create({ name: 'ok', schedule: '0 7 * * *', action: { kind: 'recipe', recipeId: 'r1' }, projectRoot: '/proj', enabled: true })
    const service = new CronService(deps)
    const run = await service.fire(job.id)
    expect(run).toMatchObject({ ok: true, missionId: 'mission-1' })
    expect(notifyFailure).not.toHaveBeenCalled()
    expect(startMission).toHaveBeenCalledOnce()
    expect(onChanged).toHaveBeenCalled()
    expect(store.get(job.id)?.lastRun).toMatchObject({ ok: true, missionId: 'mission-1' })
  })

  it('fire com projeto fechado → skipped project-closed + notifyFailure', async () => {
    const { deps, store, notifyFailure } = makeDeps({ currentProject: () => '/outro' })
    const job = store.create({ name: 'x', schedule: '0 7 * * *', action: { kind: 'recipe', recipeId: 'r1' }, projectRoot: '/proj', enabled: true })
    const service = new CronService(deps)
    const run = await service.fire(job.id)
    expect(run).toMatchObject({ ok: false, skipped: 'project-closed' })
    expect(notifyFailure).toHaveBeenCalledOnce()
  })

  it('fire com pasta não confiável → skipped untrusted + notifyFailure', async () => {
    const { deps, store, notifyFailure } = makeDeps({ isTrusted: () => false })
    const job = store.create({ name: 'x', schedule: '0 7 * * *', action: { kind: 'recipe', recipeId: 'r1' }, projectRoot: '/proj', enabled: true })
    const service = new CronService(deps)
    const run = await service.fire(job.id)
    expect(run).toMatchObject({ ok: false, skipped: 'untrusted' })
    expect(notifyFailure).toHaveBeenCalledOnce()
  })

  it('fire com missão anterior ainda rodando → skipped overlap, SEM notifyFailure', async () => {
    const { deps, store, notifyFailure } = makeDeps({ missionStatus: () => 'running' })
    const job = store.create({
      name: 'x', schedule: '0 7 * * *', action: { kind: 'recipe', recipeId: 'r1' }, projectRoot: '/proj', enabled: true,
      lastRun: { at: 1, ok: true, missionId: 'm-old' },
    })
    const service = new CronService(deps)
    const run = await service.fire(job.id)
    expect(run).toMatchObject({ ok: false, skipped: 'overlap' })
    expect(await service.fire(job.id)).toMatchObject({ ok: false, skipped: 'overlap', missionId: 'm-old' })
    expect(notifyFailure).not.toHaveBeenCalled()
  })

  it('allows only one in-flight start for a job before the first result persists', async () => {
    let release!: (mission: { id: string }) => void
    const startMission = vi.fn(() => new Promise<{ id: string }>((resolve) => { release = resolve }))
    const { deps, store } = makeDeps({ startMission })
    const job = store.create({ name: 'x', schedule: '0 7 * * *', action: { kind: 'recipe', recipeId: 'r1' }, projectRoot: '/proj', enabled: true })
    const service = new CronService(deps)
    const first = service.fire(job.id)
    const second = service.fire(job.id)
    release({ id: 'only-mission' })
    expect(await first).toMatchObject({ ok: true, missionId: 'only-mission' })
    expect(startMission).toHaveBeenCalledOnce()
    expect(await second).toMatchObject({ ok: false, skipped: 'overlap' })
    expect(store.get(job.id)?.lastRun?.missionId).toBe('only-mission')
  })

  it('fire com receita apagada → lastRun.error + notifyFailure', async () => {
    const { deps, store, notifyFailure } = makeDeps({ recipes: { get: () => null } })
    const job = store.create({ name: 'x', schedule: '0 7 * * *', action: { kind: 'recipe', recipeId: 'r1' }, projectRoot: '/proj', enabled: true })
    const service = new CronService(deps)
    const run = await service.fire(job.id)
    expect(run.ok).toBe(false)
    expect(run.error).toMatch(/receita não encontrada/)
    expect(notifyFailure).toHaveBeenCalledOnce()
  })

  it('fire com startMission rejeitando → lastRun.error + notifyFailure; cron não derruba', async () => {
    const startMission = vi.fn().mockRejectedValue(new Error('worktree falhou'))
    const { deps, store, notifyFailure } = makeDeps({ startMission })
    const job = store.create({ name: 'x', schedule: '0 7 * * *', action: { kind: 'recipe', recipeId: 'r1' }, projectRoot: '/proj', enabled: true })
    const service = new CronService(deps)
    const run = await service.fire(job.id)
    expect(run.ok).toBe(false)
    expect(run.error).toMatch(/worktree falhou/)
    expect(notifyFailure).toHaveBeenCalledOnce()
  })

  it('fire com intake required faltando → lastRun.error "intake incompleto"', async () => {
    const missingRecipe: Recipe = { ...recipeR1, intake: [{ id: 'y', label: 'Y' }] }
    const { deps, store, notifyFailure } = makeDeps({ recipes: { get: () => missingRecipe } })
    const job = store.create({ name: 'x', schedule: '0 7 * * *', action: { kind: 'recipe', recipeId: 'r1' }, projectRoot: '/proj', enabled: true })
    const service = new CronService(deps)
    const run = await service.fire(job.id)
    expect(run.ok).toBe(false)
    expect(run.error).toMatch(/intake incompleto: y/)
    expect(notifyFailure).toHaveBeenCalledOnce()
  })

  it('fire de receita com gates: propaga em MissionStartInput.gates, não dobrado no intake', async () => {
    const { deps, store, startMission } = makeDeps()
    const job = store.create({ name: 'x', schedule: '0 7 * * *', action: { kind: 'recipe', recipeId: 'r1' }, projectRoot: '/proj', enabled: true })
    const service = new CronService(deps)
    await service.fire(job.id)
    expect(startMission).toHaveBeenCalledWith(expect.objectContaining({ gates: recipeR1.gates }))
    const input = startMission.mock.calls[0][0]
    expect(input.intake).not.toMatch(/Gates de aprovação/)
  })

  it('fire com action kind mission usa missionInput direto (sem recipes.get)', async () => {
    const recipesGet = vi.fn()
    const { deps, store, startMission } = makeDeps({ recipes: { get: recipesGet } })
    const missionInput = { name: 'M', mode: 'free' as const, intake: 'faça x' }
    const job = store.create({ name: 'x', schedule: '0 7 * * *', action: { kind: 'mission', missionInput }, projectRoot: '/proj', enabled: true })
    const service = new CronService(deps)
    await service.fire(job.id)
    expect(recipesGet).not.toHaveBeenCalled()
    expect(startMission).toHaveBeenCalledWith(missionInput)
  })

  it('fire de job inexistente lança erro', async () => {
    const { deps } = makeDeps()
    const service = new CronService(deps)
    await expect(service.fire('ghost')).rejects.toThrow(/agendamento não encontrado/)
  })

  // --- setEnabled / delete / stop ---

  it('setEnabled(false) para o handle; setEnabled(true) religa', () => {
    const { deps, calls } = makeDeps()
    const service = new CronService(deps)
    const job = service.create({ name: 'x', schedule: '0 7 * * *', action: { kind: 'recipe', recipeId: 'r1' } })
    expect(calls).toHaveLength(1)
    service.setEnabled(job.id, false)
    expect(calls[0].stop).toHaveBeenCalledOnce()
    service.setEnabled(job.id, true)
    expect(calls).toHaveLength(2)
  })

  it('setEnabled de id inexistente lança erro', () => {
    const { deps } = makeDeps()
    const service = new CronService(deps)
    expect(() => service.setEnabled('ghost', true)).toThrow(/agendamento não encontrado/)
  })

  it('delete() para o handle e remove do store', () => {
    const { deps, calls, store } = makeDeps()
    const service = new CronService(deps)
    const job = service.create({ name: 'x', schedule: '0 7 * * *', action: { kind: 'recipe', recipeId: 'r1' } })
    expect(service.delete(job.id)).toBe(true)
    expect(calls[0].stop).toHaveBeenCalledOnce()
    expect(store.get(job.id)).toBeNull()
  })

  it('stop() para todos os handles sem apagar do disco', () => {
    const { deps, calls, store } = makeDeps()
    const service = new CronService(deps)
    service.create({ name: 'a', schedule: '0 7 * * *', action: { kind: 'recipe', recipeId: 'r1' } })
    service.create({ name: 'b', schedule: '0 8 * * *', action: { kind: 'recipe', recipeId: 'r1' } })
    service.stop()
    expect(calls[0].stop).toHaveBeenCalledOnce()
    expect(calls[1].stop).toHaveBeenCalledOnce()
    expect(store.list()).toHaveLength(2)
  })
})
