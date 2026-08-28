// F8 (Harness automático) — tela dedicada "Harness por tipo de task" (cockpit → Setup).
// Um card por tipo (os 9 de taskTypes.ts) com CLI, modelo, tier, effort, role, skills e gates:
// é aqui que se decide QUAL CLI e QUAL modelo cada tipo de tarefa usa. Antes isso morava numa
// tabelinha dentro do SettingsPanel (só tier/effort/skills/gates) — a edição foi movida inteira
// para cá, para não haver dois editores da mesma chave de settings.
//
// Persistência (settings, tudo aditivo — ausente = comportamento de antes):
//   autoHarness    liga a classificação automática + escolhe o classificador
//   harnessOverride  patch por tipo sobre a tabela builtin (harnessTable.effectiveHarness)
//   modelTiers     CLI × tier → id de modelo concreto (fallback quando o tipo não fixa `model`)
//
// Precedência no spawn (queen/tools.ts, agent_invoke): invocação explícita > profile/roster >
// esta tabela > default do CLI. Ou seja: nada aqui atropela um model pedido na invocação.

import { useMemo, useState } from 'react'
import { useSettings } from '../store/settingsStore'
import type { AgentRole, EffortLevel } from '@shared/types'
import { TASK_TYPES, type TaskType } from '@shared/taskTypes'
import {
  effectiveHarness,
  tierModel,
  MODEL_TIERS,
  type ModelTier,
  type ModelTiers,
  type HarnessEntryOverride,
} from '@shared/harnessTable'
import { KNOWN_CLIS, CLI_MODELS, type CliId } from '@shared/providers'
import { RoleBadge } from './RoleBadge'

const EFFORT_LEVELS: readonly EffortLevel[] = ['minimal', 'low', 'medium', 'high', 'xhigh']
const ROLES: readonly AgentRole[] = ['orchestrator', 'executor', 'scout', 'reviewer']

/** Descrição curta de cada tipo — o card precisa dizer o que ele significa para ser útil
 *  a quem não leu o design. Texto nosso, derivado das definições de taskTypes.ts. */
const TYPE_HINT: Record<TaskType, string> = {
  fix: 'bug com reprodução',
  feature: 'capacidade nova, muda contrato',
  refactor: 'estrutura muda, comportamento não',
  investigate: 'entrega conhecimento, não diff',
  review: 'julga artefato pronto',
  test: 'cobre comportamento existente',
  docs: 'texto técnico derivado do código',
  design: 'visual/interação/copy',
  ops: 'dependência, build, CI, config',
}

function parseCsv(s: string): string[] {
  return s.split(',').map((x) => x.trim()).filter(Boolean)
}

function slugLabel(label: string): string {
  return label.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'gate'
}

export function TaskHarnessPanel({ onClose, embedded }: { onClose: () => void; embedded?: boolean }) {
  const settings = useSettings((s) => s.settings)
  const patch = useSettings((s) => s.patch)

  const [enabled, setEnabled] = useState(settings.autoHarness?.enabled ?? false)
  const [classifier, setClassifier] = useState<'heuristica' | 'llm'>(settings.autoHarness?.classifier ?? 'heuristica')
  const [override, setOverride] = useState<Partial<Record<TaskType, HarnessEntryOverride>>>(settings.harnessOverride ?? {})
  const [modelTiers, setModelTiers] = useState<ModelTiers>(settings.modelTiers ?? {})
  const [saved, setSaved] = useState(false)

  const table = useMemo(() => effectiveHarness(override), [override])

  function patchType(type: TaskType, p: HarnessEntryOverride) {
    setSaved(false)
    setOverride((cur) => ({ ...cur, [type]: { ...cur[type], ...p } }))
  }
  function resetType(type: TaskType) {
    setSaved(false)
    setOverride((cur) => {
      const next = { ...cur }
      delete next[type]
      return next
    })
  }
  function resetAll() {
    setSaved(false)
    setOverride({})
  }
  function patchTier(cli: CliId, tier: ModelTier, model: string) {
    setSaved(false)
    setModelTiers((cur) => {
      const col = { ...(cur[cli] ?? {}) }
      if (model.trim()) col[tier] = model.trim()
      else delete col[tier]
      const next = { ...cur, [cli]: col }
      if (Object.keys(col).length === 0) delete next[cli]
      return next
    })
  }

  async function save() {
    await patch({
      autoHarness: { enabled, classifier },
      harnessOverride: override,
      modelTiers,
    })
    setSaved(true)
    if (!embedded) onClose()
  }

  /**
   * O que o spawn vai passar como --model para este tipo (a invocação explícita sempre vence).
   * '' quando não dá para saber aqui: sem CLI fixado, o modelo sai da coluna do CLI que o
   * agente usar — prometer um id concreto seria mentira para quem rodar em outro CLI.
   */
  function resolvedModel(type: TaskType): string {
    const e = table[type]
    if (e.model) return e.model
    if (e.cli) return tierModel(e.cli, e.tier, modelTiers) ?? ''
    return ''
  }

  const sel = 'rounded border border-zinc-700 bg-zinc-800 px-1 py-0.5 text-[11px] text-zinc-200'
  const fieldLbl = 'mb-0.5 block text-[9px] uppercase tracking-wider text-zinc-500'

  const body = (
    <div
      className={embedded ? 'h-full w-full overflow-y-auto p-4 text-sm' : 'max-h-[80vh] w-[46rem] overflow-y-auto rounded border border-zinc-700 bg-zinc-900 p-4 text-sm'}
      onClick={embedded ? undefined : (e) => e.stopPropagation()}
      data-testid="task-harness-panel"
    >
      <div className="mb-1 flex items-center gap-2">
        <div className="font-semibold">Harness por tipo de task</div>
        <button
          type="button"
          data-testid="harness-reset-all"
          onClick={resetAll}
          className="ml-auto text-[10px] text-zinc-500 underline"
        >
          restaurar padrão
        </button>
      </div>
      <p className="mb-3 text-[11px] text-zinc-500">
        Cada tipo de tarefa escolhe o CLI e o modelo do subagente. A invocação explícita e o
        model do próprio agente continuam vencendo isto — a tabela só preenche o que ficou vazio.
      </p>

      <div className="mb-3 flex flex-wrap items-center gap-3 rounded border border-zinc-800 bg-zinc-950/40 p-2">
        <label className="flex items-center gap-1 text-[11px] text-zinc-300">
          <input
            aria-label="harnessEnabled"
            type="checkbox"
            checked={enabled}
            onChange={(e) => { setSaved(false); setEnabled(e.target.checked) }}
          />
          habilitado
        </label>
        <span className="text-[10px] text-zinc-500">classifica o intake e aplica a tabela</span>
        <label className="ml-auto flex items-center gap-1 text-[11px] text-zinc-400">
          classificador
          <select
            aria-label="harnessClassifier"
            value={classifier}
            onChange={(e) => { setSaved(false); setClassifier(e.target.value as 'heuristica' | 'llm') }}
            className={sel}
          >
            <option value="heuristica">heurística</option>
            <option value="llm">llm</option>
          </select>
        </label>
      </div>

      <div className="space-y-2" data-testid="harness-cards">
        {TASK_TYPES.map((type) => {
          const entry = table[type]
          const cli = entry.cli
          const resolved = resolvedModel(type)
          const dirty = override[type] !== undefined
          return (
            <div
              key={type}
              data-testid={`harness-card-${type}`}
              className={`rounded border p-2 ${dirty ? 'border-sky-800 bg-sky-950/20' : 'border-zinc-800 bg-zinc-950/40'}`}
            >
              <div className="mb-1.5 flex items-center gap-2">
                <RoleBadge role={entry.role} />
                <span className="font-mono text-xs text-zinc-200">{type}</span>
                <span className="text-[10px] text-zinc-500">{TYPE_HINT[type]}</span>
                <button
                  type="button"
                  data-testid={`harness-reset-${type}`}
                  onClick={() => resetType(type)}
                  className="ml-auto text-[10px] text-zinc-500 underline"
                >
                  restaurar
                </button>
              </div>

              <div className="flex flex-wrap items-end gap-2">
                <div>
                  <span className={fieldLbl}>CLI</span>
                  <select
                    aria-label={`harness-cli-${type}`}
                    value={cli ?? ''}
                    onChange={(e) => patchType(type, { cli: (e.target.value || undefined) as CliId | undefined })}
                    className={`${sel} w-28`}
                  >
                    <option value="">— do agente —</option>
                    {KNOWN_CLIS.map((c) => <option key={c} value={c}>{c}</option>)}
                  </select>
                </div>
                <div>
                  <span className={fieldLbl}>modelo</span>
                  <input
                    aria-label={`harness-model-${type}`}
                    list={cli ? `models-${cli}` : undefined}
                    value={entry.model ?? ''}
                    placeholder={resolved ? `${resolved} (tier)` : 'por tier'}
                    onChange={(e) => patchType(type, { model: e.target.value })}
                    className={`${sel} w-40`}
                  />
                </div>
                <div>
                  <span className={fieldLbl}>tier</span>
                  <select
                    aria-label={`harness-tier-${type}`}
                    value={entry.tier}
                    onChange={(e) => patchType(type, { tier: e.target.value as ModelTier })}
                    className={sel}
                  >
                    {MODEL_TIERS.map((t) => <option key={t} value={t}>{t}</option>)}
                  </select>
                </div>
                <div>
                  <span className={fieldLbl}>effort mín.</span>
                  <select
                    aria-label={`harness-floor-${type}`}
                    value={entry.effortFloor}
                    onChange={(e) => patchType(type, { effortFloor: e.target.value as EffortLevel })}
                    className={sel}
                  >
                    {EFFORT_LEVELS.map((l) => <option key={l} value={l}>{l}</option>)}
                  </select>
                </div>
                <div>
                  <span className={fieldLbl}>effort máx.</span>
                  <select
                    aria-label={`harness-ceil-${type}`}
                    value={entry.effortCeil}
                    onChange={(e) => patchType(type, { effortCeil: e.target.value as EffortLevel })}
                    className={sel}
                  >
                    {EFFORT_LEVELS.map((l) => <option key={l} value={l}>{l}</option>)}
                  </select>
                </div>
                <div>
                  <span className={fieldLbl}>role sugerido</span>
                  <select
                    aria-label={`harness-role-${type}`}
                    value={entry.role}
                    onChange={(e) => patchType(type, { role: e.target.value as AgentRole })}
                    className={sel}
                  >
                    {ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
                  </select>
                </div>
              </div>

              <div className="mt-1.5 flex flex-wrap gap-2">
                <label className="flex-1 basis-56">
                  <span className={fieldLbl}>skills</span>
                  <input
                    aria-label={`harness-skills-${type}`}
                    value={entry.skills.join(', ')}
                    onChange={(e) => patchType(type, { skills: parseCsv(e.target.value) })}
                    className={`${sel} w-full`}
                  />
                </label>
                <label className="flex-1 basis-56">
                  <span className={fieldLbl}>gates</span>
                  <input
                    aria-label={`harness-gates-${type}`}
                    value={entry.gates.map((g) => g.label).join(', ')}
                    onChange={(e) => patchType(type, {
                      gates: parseCsv(e.target.value).map((label) => ({ id: `${type}-${slugLabel(label)}`, label })),
                    })}
                    className={`${sel} w-full`}
                  />
                </label>
              </div>

              <div className="mt-1 text-[10px] text-zinc-500" data-testid={`harness-resolved-${type}`}>
                spawn: {cli ?? 'CLI do agente'} ·{' '}
                {entry.model || resolved || (cli
                  ? `tier ${entry.tier} sem modelo — default do CLI`
                  : `tier ${entry.tier} na coluna do CLI do agente`)}
              </div>
            </div>
          )
        })}
      </div>

      {/* datalists de modelo por CLI — sugestão, não restrição (id custom continua válido) */}
      {KNOWN_CLIS.map((c) => (
        <datalist key={c} id={`models-${c}`}>
          {CLI_MODELS[c].map((m) => <option key={m} value={m} />)}
        </datalist>
      ))}

      <div className="mt-4 border-t border-zinc-800 pt-2">
        <div className="mb-1 text-xs font-semibold text-zinc-400">Modelos por tier</div>
        <p className="mb-2 text-[11px] text-zinc-500">
          Usado quando o tipo não fixa um modelo: o tier vira um id concreto na coluna do CLI
          que for rodar. Vazio = o CLI decide sozinho.
        </p>
        <table className="w-full text-left text-[10px]" data-testid="model-tiers-table">
          <thead>
            <tr className="text-zinc-500">
              <th className="pr-1 font-normal">CLI</th>
              {MODEL_TIERS.map((t) => <th key={t} className="pr-1 font-normal">{t}</th>)}
            </tr>
          </thead>
          <tbody>
            {KNOWN_CLIS.map((c) => (
              <tr key={c}>
                <td className="pr-1 py-0.5 font-mono text-zinc-300">{c}</td>
                {MODEL_TIERS.map((t) => (
                  <td key={t} className="pr-1">
                    <input
                      aria-label={`modeltier-${c}-${t}`}
                      list={`models-${c}`}
                      value={modelTiers[c]?.[t] ?? ''}
                      onChange={(e) => patchTier(c, t, e.target.value)}
                      className={`${sel} w-full`}
                    />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="mt-4 flex items-center justify-end gap-2">
        {saved && <span className="text-[10px] text-emerald-400" data-testid="harness-saved">salvo</span>}
        {!embedded && (
          <button onClick={onClose} className="rounded bg-zinc-800 px-2 py-0.5 text-xs text-zinc-300">cancelar</button>
        )}
        <button onClick={save} className="rounded bg-sky-600 px-2 py-0.5 text-xs text-white">salvar</button>
      </div>
    </div>
  )

  if (embedded) return body
  return (
    <div className="absolute inset-0 z-50 flex items-center justify-center bg-black/50" onClick={onClose}>
      {body}
    </div>
  )
}
