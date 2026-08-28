import { useEffect, useMemo, useState } from 'react'
import type { MissionMode, MissionRosterEntry } from '@shared/missions'
import type { Recipe, RecipeRosterEntry } from '@shared/recipes'
import { materializeIntake } from '@shared/recipes'
import type { Profile } from '@shared/ipc'
import { useMissions } from '../store/missionStore'
import { useProject } from '../store/projectStore'
import { useGrid } from '../store/gridStore'
import { useSettings } from '../store/settingsStore'
import { paneFromProfile } from '../missions/paneFromProfile'
import { basename } from '../util/basename'
// F8 (Harness automático) §3.4 ponto 3 — classificador local + tabela efetiva para o chip
// explicável do passo 2 (tipo · complexidade · confiança, com pré-preenchimento editável).
import { classify, type Classification } from '@shared/taskClassifier'
import { TASK_TYPES, COMPLEXITIES, type TaskType, type Complexity } from '@shared/taskTypes'
import { effectiveHarness } from '@shared/harnessTable'

/**
 * F8 §4.14 — resolve um roster entry de receita contra os perfis efetivos do projeto:
 * profileId direto, senão profileHint por id, senão por basename do command. null = sem
 * match — o wizard degrada para o usuário completar manualmente (chips de roster), nunca
 * erro fatal (ao contrário do cron, que falha o disparo — MissionRunner/§4.8).
 * `excludeIds` evita que dois slots do roster (ex.: dois hints 'claude') colapsem no MESMO
 * perfil — cada slot já resolvido "consome" seu perfil para os próximos (§4.14).
 */
export function resolveRecipeRosterEntry(
  entry: RecipeRosterEntry,
  profiles: Profile[],
  excludeIds?: Set<string>,
): Profile | null {
  const available = excludeIds ? profiles.filter((p) => !excludeIds.has(p.id)) : profiles
  if (entry.profileId) {
    const byId = available.find((p) => p.id === entry.profileId)
    if (byId) return byId
  }
  const hint = entry.profileHint
  if (!hint) return null
  const direct = available.find((p) => p.id === hint)
  if (direct) return direct
  const hintBase = basename(hint).toLowerCase()
  return available.find((p) => basename(p.command).toLowerCase() === hintBase) ?? null
}

/** Preâmbulo de protocolo injetado no maestro: subagentes + loop puro (só orquestra). */
export function squadPreamble(roster: MissionRosterEntry[], intake: string): string {
  const names = roster.map((r) => `- ${r.agent} (${r.role}) — subagente`).join('\n')
  return [
    'Você é o maestro (orchestrator) desta missão squad no Maestro.',
    'Modelo: você é o PAI na árvore de agentes; os outros CLIs do roster são seus SUBAGENTES.',
    'Regra de ouro: você SÓ ORQUESTRA. Não edita arquivos, não roda shell/build/testes, não implementa.',
    'Toda execução = despachar um subagente via agent_invoke. Após CADA subagente o controle volta a você.',
    '',
    'Subagentes disponíveis (agent_invoke por nome):',
    names || '- (roster vazio)',
    'Árvore ao vivo: list_agents. Inspecionar filho: read_terminal / await_agent(subagentId).',
    '',
    'Loop (um subagente / uma task por vez):',
    '1) task_create para o quadro humano;',
    '2) agent_invoke(agent, briefing, model?, effort?, taskType?, complexity?) — spawna subagente (filho seu) com briefing;',
    '3) PARE e espere o subagente (handoff_submit → wake no seu terminal; opcional await_agent);',
    '4) handoff_list → task_update → próximo subagente / gate / done.',
    'Nunca continue como se o subagente tivesse terminado sem handoff. Cada entrega devolve o bastão a você.',
    'Prefira agent_invoke a spawn_sub_agent/spawn_terminal — só agent_invoke registra handoff + briefing.',
    '',
    'Roteamento: tarefa simples/repetitiva → model barato/rápido (ex. haiku/sonnet) e effort baixo;',
    'reserve o modelo forte (default) para trabalho difícil.',
    'Harness automático: se model/effort ficarem de fora, passe taskType',
    '(fix/feature/refactor/investigate/review/test/docs/design/ops) e complexity',
    '(trivial/simples/media/complexa/fronteira) — com harness ligado nas configs, isso resolve model/effort.',
    'Etapa que precise de aprovação humana: mission_set_status(status:"gate", reason).',
    'Reinício: re-sincronize com handoff_list + list_agents (subagentes órfãos podem estar abertos).',
    'Subagente travado: cobre com read_terminal/write_terminal; se necessário kill_terminal — nunca faça o trabalho no lugar dele.',
    '',
    'Intake da missão:',
    intake || '(sem intake)',
  ].join('\n')
}

/** slug de nome de missão: lowercase, [a-z0-9-], máx. 24 chars (espelha worktreeService). */
export function missionSlug(name: string): string {
  const s = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 24)
    .replace(/-+$/, '')
  return s || 'mission'
}

/** Preview de branch/path antes do create (id real só existe no main). */
export function previewWorktree(root: string, name: string): { branch: string; path: string } {
  const s = missionSlug(name || 'mission')
  const id8 = 'xxxxxxxx'
  const branch = `maestro/${s}-${id8}`
  const sep = root.includes('\\') ? '\\' : '/'
  const cleaned = root.replace(/[/\\]+$/, '')
  const parts = cleaned.split(/[/\\]/)
  const base = parts.pop() ?? 'project'
  const parent = parts.join(sep)
  const path = parent
    ? `${parent}${sep}${base}-worktrees${sep}${s}-${id8}`
    : `${base}-worktrees${sep}${s}-${id8}`
  return { branch, path }
}

type Step = 1 | 2 | 3

const MODES: { mode: MissionMode; name: string; desc: string }[] = [
  {
    mode: 'free',
    name: 'Livre',
    desc: 'Exploração — você escolhe os panes e o fluxo.',
  },
  {
    mode: 'squad',
    name: 'Squad',
    desc: 'Um maestro orquestra um roster de agentes via handoffs.',
  },
]

export function MissionWizard({ onClose, initialRecipeId }: { onClose: () => void; initialRecipeId?: string }) {
  const currentProject = useProject((s) => s.currentProject)
  const profiles = useProject((s) => s.profiles)
  const setActive = useMissions((s) => s.setActive)
  const refresh = useMissions((s) => s.refresh)

  const [step, setStep] = useState<Step>(1)
  const [mode, setMode] = useState<MissionMode>('free')
  const [name, setName] = useState('')
  const [intake, setIntake] = useState('')
  const [maestroId, setMaestroId] = useState('')
  const [rosterIds, setRosterIds] = useState<string[]>([])
  const [useWorktree, setUseWorktree] = useState(false)
  const [isRepo, setIsRepo] = useState(false)
  const [repoChecked, setRepoChecked] = useState(false)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')

  // F8 §4.14 — receita (opcional): cardápio + autofill de modo/roster/intake.
  const [recipes, setRecipes] = useState<Recipe[]>([])
  const [selectedRecipeId, setSelectedRecipeId] = useState('')
  const [intakeValues, setIntakeValues] = useState<Record<string, string>>({})
  const selectedRecipe = useMemo(() => recipes.find((r) => r.id === selectedRecipeId) ?? null, [recipes, selectedRecipeId])

  // maestro = agentes role orchestrator do catálogo (F3); roster = qualquer agente
  const orchestrators = useMemo(() => profiles.filter((p) => p.role === 'orchestrator'), [profiles])

  // F8 (Harness automático) §3.4 ponto 3 — chip explicável do intake. Debounce 300ms (mesmo
  // molde de MarketplacePanel.tsx). `chipTouched` trava o pré-preenchimento automático assim
  // que o usuário editar um dos selects manualmente — nunca sobrescreve escolha manual.
  const harnessOverride = useSettings((s) => s.settings.harnessOverride)
  const harnessTable = useMemo(() => effectiveHarness(harnessOverride), [harnessOverride])
  const [classification, setClassification] = useState<Classification | null>(null)
  const [chipType, setChipType] = useState<TaskType | ''>('')
  const [chipComplexity, setChipComplexity] = useState<Complexity>('media')
  const [chipTouched, setChipTouched] = useState(false)

  useEffect(() => {
    if (selectedRecipe || !intake.trim()) {
      setClassification(null)
      return
    }
    const t = setTimeout(() => {
      const c = classify(intake)
      setClassification(c)
      // confiança < 0.5 (ou tipo null) não aplica nada — só informa (design §4.2)
      if (!chipTouched && c.type && c.confidence >= 0.5) {
        setChipType(c.type)
        setChipComplexity(c.complexity)
      }
    }, 300)
    return () => clearTimeout(t)
  }, [intake, selectedRecipe, chipTouched])

  const chipLabel = classification
    ? classification.type && classification.confidence >= 0.5
      ? `${classification.type} · ${classification.complexity} · ${classification.confidence.toFixed(2)}`
      : 'não classificado'
    : ''

  function signalTooltip(c: Classification): string {
    if (c.signals.length === 0) return 'sem sinal — texto curto ou vago demais'
    return c.signals.slice(0, 3).map((s) => `${s.id}: "${s.evidence}" (peso ${s.weight})`).join('\n')
  }

  useEffect(() => {
    let cancelled = false
    void window.term.invoke('recipes:list', undefined)
      .then((list) => {
        if (cancelled) return
        const safe = list ?? []
        setRecipes(safe)
        // vindo de RecipesPanel "usar" (App.tsx) — pré-seleciona sem esperar o usuário escolher.
        if (initialRecipeId) {
          const preselected = safe.find((r) => r.id === initialRecipeId)
          if (preselected) applyRecipe(preselected)
        }
      })
      .catch(() => { /* cardápio é opcional — sem lista, wizard segue sem autofill */ })
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- roda 1x no mount; initialRecipeId é fixo por instância
  }, [])

  /** Trava o modo e pré-preenche roster (delta = hints sem match) + intake para `recipe`. */
  function applyRecipe(recipe: Recipe) {
    setSelectedRecipeId(recipe.id)
    setMode(recipe.mode)
    const seeded: Record<string, string> = {}
    for (const f of recipe.intake) if (f.value) seeded[f.id] = f.value
    setIntakeValues(seeded)
    if (recipe.mode === 'squad') {
      const orchEntry = recipe.roster.find((e) => e.role === 'orchestrator')
      const resolvedOrch = orchEntry ? resolveRecipeRosterEntry(orchEntry, profiles) : null
      setMaestroId(resolvedOrch?.id ?? '')
      // cada slot já resolvido consome seu perfil — evita 2 slots colapsando no mesmo hint
      const usedIds = new Set<string>(resolvedOrch ? [resolvedOrch.id] : [])
      const rosterProfileIds: string[] = []
      for (const e of recipe.roster.filter((r) => r.role !== 'orchestrator')) {
        const match = resolveRecipeRosterEntry(e, profiles, usedIds)
        if (match) { rosterProfileIds.push(match.id); usedIds.add(match.id) }
      }
      setRosterIds(rosterProfileIds)
    }
  }

  /** Escolha manual no <select> do passo 1. */
  function selectRecipe(id: string) {
    if (!id) { setSelectedRecipeId(''); return }
    const recipe = recipes.find((r) => r.id === id)
    if (recipe) applyRecipe(recipe)
  }

  useEffect(() => {
    let cancelled = false
    async function check() {
      if (!currentProject) {
        if (!cancelled) {
          setIsRepo(false)
          setRepoChecked(true)
        }
        return
      }
      try {
        const st = await window.term.invoke('git:status', undefined)
        if (!cancelled) {
          setIsRepo(st.isRepo)
          setRepoChecked(true)
        }
      } catch {
        if (!cancelled) {
          setIsRepo(false)
          setRepoChecked(true)
        }
      }
    }
    void check()
    return () => { cancelled = true }
  }, [currentProject])

  const worktreeEnabled = Boolean(currentProject) && isRepo
  const preview = useMemo(
    () => (currentProject ? previewWorktree(currentProject, name) : null),
    [currentProject, name],
  )

  function canNextFrom1(): boolean {
    return mode === 'free' || mode === 'squad'
  }

  function canNextFrom2(): boolean {
    if (name.trim().length === 0) return false
    // receita ativa: campos required sem value nem delta bloqueiam o avanço (§4.14 ponto 3)
    if (selectedRecipe && !materializeIntake(selectedRecipe, intakeValues).ok) return false
    // squad exige maestro (orchestrator) + ao menos 1 agente no roster
    if (mode === 'squad') return maestroId !== '' && rosterIds.length >= 1
    return true
  }

  function toggleRoster(id: string) {
    setRosterIds((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]))
  }

  function buildRoster(): MissionRosterEntry[] {
    return rosterIds
      .map((id) => profiles.find((p) => p.id === id))
      .filter((p): p is NonNullable<typeof p> => p != null)
      .map((p) => ({ agent: p.name, profileId: p.id, role: p.role ?? 'executor' }))
  }

  /** intake final: materializado da receita (quando houver) ou o texto livre do passo 2. */
  function resolveIntake(): string {
    if (!selectedRecipe) return intake
    const materialized = materializeIntake(selectedRecipe, intakeValues)
    return materialized.ok ? materialized.intake : intake
  }

  async function create() {
    if (!name.trim()) {
      setErr('Nome é obrigatório')
      return
    }
    if (mode === 'squad' && (!maestroId || rosterIds.length < 1)) {
      setErr('Squad exige um maestro e ao menos 1 agente no roster')
      return
    }
    setBusy(true)
    setErr('')
    try {
      const roster = mode === 'squad' ? buildRoster() : undefined
      const finalIntake = resolveIntake()
      const r = await window.term.invoke('mission:create', {
        name: name.trim(),
        mode,
        intake: finalIntake,
        useWorktree: useWorktree && worktreeEnabled,
        roster,
        maestroProfileId: mode === 'squad' ? maestroId : undefined,
      })
      if (!r.ok) {
        setErr(r.message)
        return
      }
      setActive(r.mission.id)
      // squad: spawna o pane do maestro (role orchestrator) e injeta o preâmbulo+intake
      if (mode === 'squad' && roster) {
        const maestro = profiles.find((p) => p.id === maestroId)
        if (maestro) {
          // F9 (Config Geral): settings.orchestratorModel só entra quando o próprio
          // perfil do maestro não define um model — o default do agente continua vencendo.
          const orchestratorModel = useSettings.getState().settings.orchestratorModel
          const invocation = !maestro.model && orchestratorModel ? { model: orchestratorModel } : undefined
          const pane = paneFromProfile(maestro, {
            projectRoot: currentProject,
            mission: { id: r.mission.id, worktreePath: r.mission.worktreePath },
            invocation,
          })
          useGrid.getState().addPane(pane)
          await window.term.invoke('mission:attachPane', { missionId: r.mission.id, paneId: pane.id })
          // F8 §4.14 ponto 4 — gates da receita anexados ao briefing do orquestrador.
          const gatesText = selectedRecipe && selectedRecipe.gates.length > 0
            ? `\n\nGates de aprovação da receita:\n${selectedRecipe.gates.map((g) => `- ${g.label}`).join('\n')}`
            : ''
          // F8 (Harness automático) §3.4 ponto 3 — chip aceito (ou corrigido) no passo 2 vira
          // contexto explícito para o maestro logo de cara. Só quando há intake livre (não
          // receita — o chip fica escondido nesse caminho, ver JSX) e um tipo foi definido.
          const classificationText = !selectedRecipe && chipType
            ? `\n\nClassificação sugerida da missão: tipo=${chipType}, complexidade=${chipComplexity} ` +
              '(heurística local — reclassifique cada agent_invoke individualmente via taskType/complexity se fizer mais sentido).'
            : ''
          void window.term.invoke('mission:injectBriefing', {
            paneId: pane.id,
            briefing: squadPreamble(roster, finalIntake) + gatesText + classificationText,
          })
        }
      }
      void refresh()
      onClose()
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60"
      data-testid="mission-wizard-slot"
    >
      <div
        className="w-[560px] max-h-[90vh] overflow-auto rounded-lg border border-zinc-700 bg-zinc-900 p-5 text-sm"
        data-testid="mission-wizard"
      >
        <div className="mb-1 flex items-center justify-between">
          <div className="text-base font-semibold">Nova Missão</div>
          <div className="text-[11px] text-zinc-500" data-testid="wizard-step-indicator">
            passo {step}/3
          </div>
        </div>

        {step === 1 && (
          <div data-testid="wizard-step-mode">
            {recipes.length > 0 && (
              <div className="mb-4">
                <div className="mb-1 text-xs text-zinc-400">Receita (opcional)</div>
                <select
                  value={selectedRecipeId}
                  onChange={(e) => selectRecipe(e.target.value)}
                  data-testid="wizard-recipe-select"
                  className="w-full rounded bg-zinc-800 p-2"
                >
                  <option value="">— nenhuma —</option>
                  {recipes.map((r) => (
                    <option key={r.id} value={r.id}>{r.name}{r.builtin ? ' (da casa)' : ''}</option>
                  ))}
                </select>
                {selectedRecipe && (
                  <div className="mt-1 text-[11px] text-zinc-500" data-testid="wizard-recipe-hint">
                    modo travado em &quot;{selectedRecipe.mode}&quot; — complete o delta no próximo passo.
                  </div>
                )}
              </div>
            )}
            <div className="mb-2 text-xs text-zinc-400">Modo</div>
            <div className="mb-4 grid grid-cols-2 gap-2">
              {MODES.map((m) => (
                <button
                  key={m.mode}
                  type="button"
                  disabled={Boolean(selectedRecipe)}
                  onClick={() => setMode(m.mode)}
                  data-testid={`mode-${m.mode}`}
                  className={`rounded border p-3 text-left disabled:opacity-50 ${
                    mode === m.mode
                      ? 'border-sky-500 bg-sky-950/30'
                      : 'border-zinc-700 bg-zinc-800/40'
                  }`}
                >
                  <div className="font-medium">{m.name}</div>
                  <div className="text-[11px] text-zinc-400">{m.desc}</div>
                </button>
              ))}
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={onClose} className="rounded px-3 py-1 text-zinc-400">
                Cancelar
              </button>
              <button
                type="button"
                disabled={!canNextFrom1()}
                onClick={() => setStep(2)}
                className="rounded bg-sky-700 px-3 py-1 text-white disabled:opacity-40"
              >
                Continuar
              </button>
            </div>
          </div>
        )}

        {step === 2 && (
          <div data-testid="wizard-step-intake">
            <div className="mb-1 text-xs text-zinc-400">Nome</div>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="mb-4 w-full rounded bg-zinc-800 p-2"
              placeholder="ex: fix auth"
              data-testid="mission-name"
              autoFocus
            />
            {selectedRecipe ? (
              <div className="mb-4 space-y-2" data-testid="recipe-intake-fields">
                <div className="text-xs text-zinc-400">Intake da receita</div>
                {selectedRecipe.intake.map((f) => {
                  const required = f.required !== false
                  const value = intakeValues[f.id] ?? ''
                  const missing = required && value.trim().length === 0
                  return (
                    <div key={f.id}>
                      <div className={`mb-0.5 text-[11px] ${missing ? 'text-amber-400' : 'text-zinc-500'}`}>
                        {f.label}{!required && ' (opcional)'}
                      </div>
                      <input
                        value={value}
                        onChange={(e) => setIntakeValues((cur) => ({ ...cur, [f.id]: e.target.value }))}
                        data-testid={`recipe-intake-${f.id}`}
                        className={`w-full rounded bg-zinc-800 p-2 text-xs ${missing ? 'border border-amber-500' : ''}`}
                      />
                    </div>
                  )
                })}
                {selectedRecipe.gates.length > 0 && (
                  <div className="text-[11px] text-zinc-500" data-testid="recipe-gates-preview">
                    Gates: {selectedRecipe.gates.map((g) => g.label).join(' · ')}
                  </div>
                )}
              </div>
            ) : (
              <>
                <div className="mb-1 text-xs text-zinc-400">
                  Briefing {mode === 'free' ? '(opcional)' : ''}
                </div>
                <textarea
                  value={intake}
                  onChange={(e) => setIntake(e.target.value)}
                  rows={4}
                  className="mb-2 w-full rounded bg-zinc-800 p-2"
                  placeholder="Contexto para os agentes…"
                  data-testid="mission-intake"
                />
                {intake.trim().length > 0 && (
                  <div
                    className="mb-4 rounded border border-zinc-800 bg-zinc-950/40 p-2 text-[11px]"
                    data-testid="harness-chip-box"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className="rounded bg-zinc-800 px-2 py-0.5 font-mono text-zinc-200"
                        data-testid="harness-chip"
                        title={classification ? signalTooltip(classification) : ''}
                      >
                        {chipLabel || 'classificando…'}
                      </span>
                      <select
                        aria-label="harness-type"
                        data-testid="harness-type-select"
                        value={chipType}
                        onChange={(e) => { setChipTouched(true); setChipType(e.target.value as TaskType | '') }}
                        className="rounded bg-zinc-800 px-1 py-0.5"
                      >
                        <option value="">— não classificado —</option>
                        {TASK_TYPES.map((t) => (
                          <option key={t} value={t}>{t}</option>
                        ))}
                      </select>
                      <select
                        aria-label="harness-complexity"
                        data-testid="harness-complexity-select"
                        value={chipComplexity}
                        onChange={(e) => { setChipTouched(true); setChipComplexity(e.target.value as Complexity) }}
                        className="rounded bg-zinc-800 px-1 py-0.5"
                      >
                        {COMPLEXITIES.map((c) => (
                          <option key={c} value={c}>{c}</option>
                        ))}
                      </select>
                    </div>
                    {chipType && (
                      <div className="mt-1 text-zinc-500" data-testid="harness-suggestion">
                        skills sugeridas: {harnessTable[chipType].skills.join(', ') || '—'} · gates sugeridos:{' '}
                        {harnessTable[chipType].gates.map((g) => g.label).join(', ') || '—'}
                      </div>
                    )}
                  </div>
                )}
              </>
            )}

            {mode === 'squad' && (
              <div data-testid="squad-config">
                <div className="mb-1 text-xs text-zinc-400">Maestro (orquestrador)</div>
                {orchestrators.length === 0 ? (
                  <div className="mb-3 text-[11px] text-amber-400" data-testid="no-orchestrator">
                    Nenhum agente com role orchestrator no catálogo — defina um em maestro.yml (role: orchestrator).
                  </div>
                ) : (
                  <select
                    value={maestroId}
                    onChange={(e) => setMaestroId(e.target.value)}
                    className="mb-4 w-full rounded bg-zinc-800 p-2"
                    data-testid="maestro-select"
                  >
                    <option value="">— selecione —</option>
                    {orchestrators.map((p) => (
                      <option key={p.id} value={p.id}>{p.name}</option>
                    ))}
                  </select>
                )}

                <div className="mb-1 text-xs text-zinc-400">Roster (≥1 agente)</div>
                <div className="mb-4 flex flex-wrap gap-2" data-testid="roster-chips">
                  {profiles.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => toggleRoster(p.id)}
                      data-testid={`roster-chip-${p.id}`}
                      data-selected={rosterIds.includes(p.id)}
                      className={`flex items-center gap-1 rounded border px-2 py-1 text-xs ${
                        rosterIds.includes(p.id) ? 'border-sky-500 bg-sky-950/40' : 'border-zinc-700'
                      }`}
                    >
                      <span className="h-2 w-2 rounded-full" style={{ background: p.color ?? '#6e7681' }} />
                      {p.name}
                    </button>
                  ))}
                  {profiles.length === 0 && (
                    <span className="text-[11px] text-zinc-500">nenhum agente no catálogo</span>
                  )}
                </div>
              </div>
            )}

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setStep(1)}
                className="rounded px-3 py-1 text-zinc-400"
              >
                Voltar
              </button>
              <button
                type="button"
                disabled={!canNextFrom2()}
                onClick={() => { setErr(''); setStep(3) }}
                className="rounded bg-sky-700 px-3 py-1 text-white disabled:opacity-40"
              >
                Continuar
              </button>
            </div>
          </div>
        )}

        {step === 3 && (
          <div data-testid="wizard-step-worktree">
            <label
              className={`mb-2 flex items-start gap-2 text-xs ${
                worktreeEnabled ? 'text-zinc-200' : 'text-zinc-500'
              }`}
            >
              <input
                type="checkbox"
                checked={useWorktree && worktreeEnabled}
                disabled={!worktreeEnabled || busy}
                onChange={(e) => setUseWorktree(e.target.checked)}
                data-testid="use-worktree"
                className="mt-0.5"
              />
              <span>
                <span className="font-medium">Isolar em git worktree</span>
                <span className="mt-0.5 block text-[11px] text-zinc-500">
                  Cria um branch e pasta irmã do repo para o trabalho da missão.
                </span>
              </span>
            </label>

            {!worktreeEnabled && repoChecked && (
              <div className="mb-3 text-[11px] text-zinc-500" data-testid="worktree-hint">
                {!currentProject
                  ? 'Abra um projeto para usar worktree.'
                  : 'Worktree indisponível — projeto não é um repositório git (ou git ausente no PATH).'}
              </div>
            )}

            {useWorktree && worktreeEnabled && preview && (
              <div
                className="mb-3 rounded border border-zinc-800 bg-zinc-950/60 p-2 font-mono text-[11px] text-zinc-400"
                data-testid="worktree-preview"
              >
                <div>
                  <span className="text-zinc-600">branch </span>
                  {preview.branch}
                </div>
                <div className="mt-0.5 break-all">
                  <span className="text-zinc-600">path </span>
                  {preview.path}
                </div>
              </div>
            )}

            {err && (
              <div className="mb-3 text-xs text-red-400" data-testid="wizard-error" role="alert">
                {err}
              </div>
            )}

            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => { setErr(''); setStep(2) }}
                className="rounded px-3 py-1 text-zinc-400"
              >
                Voltar
              </button>
              <button
                type="button"
                disabled={busy || !name.trim()}
                onClick={() => void create()}
                className="rounded bg-sky-700 px-3 py-1 text-white disabled:opacity-40"
                data-testid="create-mission"
              >
                {busy ? 'Criando…' : 'Criar'}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
