// F8 §3/4.8 — MissionRunner: componente NOVO desta fase. Nem a F2 nem a F4 têm um
// caminho main-process que crie E inicie uma missão de ponta a ponta (na F2 a criação é
// renderer-driven — wizard → mission:create, status só vira 'running' no attach de pane
// feito pelo renderer; na F4 o spawn do maestro passa pelo wizard/terminals.spawn via
// RendererBridge). O cron precisa disparar sem intervenção do usuário (janela minimizada,
// mas o renderer segue vivo) — este runner cobre esse caminho.
import { randomUUID } from 'node:crypto'
import { basename } from 'node:path'
import type { MissionStore } from './missionStore'
import type { WorktreeService } from '../git/worktreeService'
import type { RendererBridge } from '../queen/rendererBridge'
import type { BriefingInjector } from '../queen/briefing'
import type { MissionRosterEntry } from '@shared/missions'
import type { MissionStartInput, RecipeGate, RecipeRosterEntry } from '@shared/recipes'
import type { ProfileEntry } from '@shared/types'

export interface MissionRunnerDeps {
  missions: Pick<MissionStore, 'create' | 'attachPane'>
  worktrees: Pick<WorktreeService, 'add'>
  currentProject: () => string | null
  effectiveEntries: () => Record<string, ProfileEntry>
  bridge: Pick<RendererBridge, 'request'>
  briefing: Pick<BriefingInjector, 'inject'>
  /** ProjectManager.state().defaultProfile — perfil a abrir quando o disparo (cron) não tem
   * UI para perguntar qual CLI usar em missão free. Ver resolveProfileId/start() abaixo. */
  defaultProfile: () => Promise<string | null>
}

/**
 * Resolve profileId de um roster entry contra o catálogo efetivo: profileId direto (se
 * existir), senão profileHint por id, senão por basename do command (mesma regra do
 * MissionWizard §4.14). null = não resolveu — cron falha o disparo (apêndice: "o cron,
 * ao contrário [do wizard], falha o disparo se o roster não resolver").
 */
function resolveProfileId(entry: RecipeRosterEntry, entries: Record<string, ProfileEntry>): string | null {
  if (entry.profileId && entries[entry.profileId]) return entry.profileId
  const hint = entry.profileHint
  if (!hint) return null
  if (entries[hint]) return hint
  const hintBase = basename(hint).toLowerCase()
  const match = Object.entries(entries).find(
    ([id, e]) => id.toLowerCase() === hintBase || basename(e.command).toLowerCase() === hintBase,
  )
  return match ? match[0] : null
}

/** Seção de gates da receita anexada ao briefing — mesmo texto do MissionWizard (§4.14 ponto 4). */
function gatesSection(gates?: RecipeGate[]): string {
  if (!gates || gates.length === 0) return ''
  return `\n\nGates de aprovação da receita:\n${gates.map((g) => `- ${g.label}`).join('\n')}`
}

/** Preâmbulo de protocolo injetado no maestro — espelha squadPreamble do MissionWizard (F2/F4). */
function buildSquadBriefing(roster: MissionRosterEntry[], intake: string, gates?: RecipeGate[]): string {
  const names = roster.map((r) => `- ${r.agent} (${r.role}) — subagente`).join('\n')
  return [
    'Você é o maestro (orchestrator) desta missão squad no Maestro, iniciada por um agendamento (cron).',
    'Modelo: você é o PAI na árvore; os outros CLIs do roster são seus SUBAGENTES.',
    'Regra de ouro: você SÓ ORQUESTRA. Não edita arquivos, não roda shell/build/testes, não implementa.',
    'Toda execução = despachar um subagente via agent_invoke. Após CADA subagente o controle volta a você.',
    '',
    'Subagentes disponíveis (agent_invoke por nome):',
    names || '- (roster vazio)',
    'Árvore: list_agents. Inspecionar: read_terminal / await_agent(subagentId).',
    '',
    'Loop (um subagente / uma task por vez):',
    '1) task_create para o quadro humano;',
    '2) agent_invoke(agent, briefing, model?, effort?, taskType?, complexity?) — spawna subagente (filho) com briefing;',
    '3) PARE e espere o subagente (handoff_submit → wake; opcional await_agent);',
    '4) handoff_list → task_update → próximo subagente / gate / done.',
    'Nunca continue como se o subagente tivesse terminado sem handoff. Cada entrega devolve o bastão a você.',
    'Prefira agent_invoke a spawn_sub_agent/spawn_terminal.',
    'Etapa que precise de aprovação humana: mission_set_status(status:"gate", reason).',
    '',
    'Intake da missão:',
    intake || '(sem intake)',
  ].join('\n') + gatesSection(gates)
}

export class MissionRunner {
  constructor(private deps: MissionRunnerDeps) {}

  /** Cria a missão e inicia o(s) pane(s) — status vai a 'running' via attachPane. */
  async start(input: MissionStartInput): Promise<{ id: string }> {
    const root = this.deps.currentProject()
    if (!root) throw new Error('nenhum projeto aberto')

    // free mode: resolve o defaultProfile ANTES de worktrees.add/missions.create — mesma
    // ordem do squad (valida antes de criar), evita missão/worktree órfãos quando o
    // disparo (cron, sem UI) não tem como perguntar qual perfil abrir. Sem defaultProfile
    // configurado no maestro.yml, falha visível — nunca um CLI arbitrário sem supervisão.
    let freeProfileId: string | null = null
    if (input.mode === 'free') {
      freeProfileId = await this.deps.defaultProfile()
      if (!freeProfileId) throw new Error('missão free via cron exige defaultProfile no maestro.yml')
    }

    const id = randomUUID()
    let worktreePath: string | undefined
    if (input.useWorktree) {
      const wt = await this.deps.worktrees.add(root, { id, name: input.name })
      if (!wt.ok) throw new Error(wt.message)
      worktreePath = wt.path
    }

    const entries = this.deps.effectiveEntries()
    let missionRoster: MissionRosterEntry[] | undefined
    if (input.mode === 'squad') {
      if (!input.roster || input.roster.length === 0) throw new Error('missão squad sem roster')
      missionRoster = input.roster.map((r) => {
        const profileId = resolveProfileId(r, entries)
        if (!profileId) {
          throw new Error(`agente "${r.name ?? r.profileHint ?? r.role}" não resolveu perfil — roster incompleto`)
        }
        const entry = entries[profileId]
        return { agent: r.name ?? entry.name ?? profileId, profileId, role: r.role }
      })
    }

    const mission = this.deps.missions.create(root, {
      id,
      name: input.name,
      mode: input.mode,
      intake: input.intake,
      worktreePath,
      roster: missionRoster,
    })

    if (input.mode === 'squad' && missionRoster) {
      const orchestrator = missionRoster.find((r) => r.role === 'orchestrator')
      if (!orchestrator) throw new Error('roster sem orchestrator')
      const res = (await this.deps.bridge.request('terminals.spawn', {
        profileId: orchestrator.profileId,
        name: orchestrator.agent,
        mission: { id: mission.id, worktreePath },
      })) as { id?: string }
      if (!res?.id) throw new Error('spawn não retornou id do pane')
      this.deps.missions.attachPane(root, mission.id, res.id)
      this.deps.briefing.inject(
        res.id,
        buildSquadBriefing(missionRoster, mission.intake, input.gates),
        { cwd: worktreePath ?? root, role: 'orchestrator' },
      )
    } else if (input.mode === 'free' && freeProfileId) {
      // free mode: sem roster a resolver — spawna o defaultProfile e injeta o intake no
      // pane (senão nasce mudo e a missão disparada por cron não faz nada).
      const res = (await this.deps.bridge.request('terminals.spawn', {
        profileId: freeProfileId,
        mission: { id: mission.id, worktreePath },
      })) as { id?: string }
      if (!res?.id) throw new Error('spawn não retornou id do pane')
      this.deps.missions.attachPane(root, mission.id, res.id)
      this.deps.briefing.inject(
        res.id,
        `Missão iniciada por agendamento (cron).\n\nIntake:\n${mission.intake || '(sem intake)'}${gatesSection(input.gates)}`,
        { cwd: worktreePath ?? root },
      )
    }

    return { id: mission.id }
  }
}
