import { yoloInject } from '../cli/yolo'
import { harnessInject, kind } from '../cli/harness'
import { queenEnv } from '../queen/queenInfo'
import { resolveHarness, type HarnessOverride } from '@shared/agents'
import { CLI_COMMAND, type CliId } from '@shared/providers'
import type { PaneConfig, Profile } from '@shared/types'

/** Campos da missão necessários para montar um pane (evita acoplar ao MissionView inteiro). */
export type MissionPaneCtx = { id: string; worktreePath?: string }

export interface PaneFromProfileOpts {
  /** id fixo (testes); se omitido, gera UUID */
  id?: string
  parentId?: string
  projectRoot: string | null
  /**
   * Missão ativa. Quando presente: worktreePath vence o cwd do perfil,
   * injeta MAESTRO_MISSION_ID e grava missionId no PaneConfig.
   * autoStart deve passar null/undefined (não entra em missão).
   */
  mission?: MissionPaneCtx | null
  /**
   * Override de model/effort desta invocação (F3).
   * Precedência: roster (F4) > invocation > default do agente.
   * role NUNCA é sobrescrito — identidade do agente.
   */
  invocation?: HarnessOverride
  /**
   * CLI forçado pela tabela de harness (HarnessEntry.cli, tela "Harness por tipo de task").
   * Troca só o binário e zera os args do perfil — args são escritos para o CLI original e
   * não sobrevivem à troca (`-m x` do codex não existe no gemini). Role/cwd/env/cor seguem
   * do profile, e yolo/harness são re-injetados já com o comando novo.
   * Ausente, ou igual ao CLI do próprio profile, = no-op.
   */
  cli?: CliId
  /** override de queenEnv (testes); default = queenEnv(id) do cache do renderer */
  baseEnv?: Record<string, string>
}

/**
 * Monta um PaneConfig a partir de um Profile.
 * projectRoot continua o root real do projeto (trust gate de pty:create).
 * cwd do worktree da missão, quando houver, isola o working tree sem mudar o root.
 * Aplica harness (role/model/effort → flags por CLI) e yolo (role vence em conflito).
 */
export function paneFromProfile(p: Profile, opts: PaneFromProfileOpts): PaneConfig {
  const id = opts.id ?? crypto.randomUUID()
  const isProject = p.source === 'project'
  const root = opts.projectRoot
  const mission = opts.mission ?? null

  // roster: F4 — aqui só defaults do agente + invocação opcional
  const rh = resolveHarness(
    { role: p.role, model: p.model, effort: p.effort },
    opts.invocation,
  )
  // CLI forçado pelo harness: comando novo, args do perfil descartados (ver PaneFromProfileOpts.cli)
  const forced = opts.cli ? CLI_COMMAND[opts.cli] : undefined
  const swapped = forced !== undefined && kind(forced) !== kind(p.command)
  const command = swapped ? forced! : p.command
  const baseArgs = swapped ? [] : p.args
  const hi = harnessInject(command, rh)
  // role restritivo no codex supprime yolo (--sandbox read-only conflita com bypass)
  const yi = hi.suppressYolo ? { args: [] as string[], env: {} as Record<string, string> } : yoloInject(command, p.yolo)

  // worktree da missão vence o cwd do perfil (isolamento — decisão provisória F2)
  const cwd = mission?.worktreePath ?? p.cwd ?? root ?? '.'

  // ordem: queenEnv → tid → yolo → harness → p.env (usuário vence tudo)
  const env: Record<string, string> = {
    ...(opts.baseEnv ?? queenEnv(id)),
    MAESTRO_TERMINAL_ID: id,
    ...yi.env,
    ...hi.env,
    ...(p.env ?? {}),
  }
  if (mission) env.MAESTRO_MISSION_ID = mission.id

  return {
    id,
    name: p.name,
    command,
    args: [...baseArgs, ...yi.args, ...hi.args],
    cwd,
    env,
    color: p.color,
    profileId: p.id,
    origin: isProject ? 'project' : 'user',
    projectRoot: root ?? undefined,
    parentId: opts.parentId,
    autoRestart: p.autoRestart,
    role: rh.role,
    ...(mission ? { missionId: mission.id } : {}),
  }
}

/** Resolve a missão ativa no store do renderer (null se nenhuma / id órfão). */
export function resolveActiveMission(
  activeMissionId: string | null,
  missions: MissionPaneCtx[],
): MissionPaneCtx | null {
  if (!activeMissionId) return null
  return missions.find((m) => m.id === activeMissionId) ?? null
}
