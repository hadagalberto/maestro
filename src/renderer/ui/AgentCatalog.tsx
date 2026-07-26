import { useEffect, useMemo, useState } from 'react'
import { useProject } from '../store/projectStore'
import { ModelPicker } from './ModelPicker'
import type { AgentRole, EffortLevel, Profile, ProfileEntry } from '@shared/types'

// Edita o MAPA CRU de perfis globais (profiles:getGlobal), nunca o Profile resolvido
// do projectStore: o Profile perde `discuss` no merge e omite perfis `disabled` —
// round-trip por ele destruiria esses campos silenciosamente.
// Selectors zustand: manter refs estáveis (zustand v5 + React 19: selector que
// retorna array/objeto novo a cada render entra em loop infinito — React #185).

const sourceLabel: Record<Profile['source'], string> = {
  preset: 'preset',
  global: 'global',
  project: 'projeto',
}

const sourceOrder: Profile['source'][] = ['preset', 'global', 'project']

export const roleBadgeClass: Record<AgentRole, string> = {
  orchestrator: 'text-violet-400',
  executor: 'text-sky-400',
  scout: 'text-emerald-400',
  reviewer: 'text-amber-400',
}

const ROLES: AgentRole[] = ['orchestrator', 'executor', 'scout', 'reviewer']
const EFFORTS: EffortLevel[] = ['minimal', 'low', 'medium', 'high', 'xhigh']

/** CLIs sem flag local de role (só camada Queen). */
function noLocalRoleEnforcement(command: string): boolean {
  const base = (command.split(/[\\/]/).pop() ?? command)
    .replace(/\.(exe|cmd|bat|ps1)$/i, '')
    .toLowerCase()
  return base === 'gemini' || base === 'amp' || base === 'antigravity' || base === 'agy'
}

function isCodex(command: string): boolean {
  const base = (command.split(/[\\/]/).pop() ?? command)
    .replace(/\.(exe|cmd|bat|ps1)$/i, '')
    .toLowerCase()
  return base === 'codex'
}

function profileToEntry(p: Profile): ProfileEntry {
  return {
    name: p.name !== p.id ? p.name : undefined,
    command: p.command,
    args: p.args.length ? [...p.args] : undefined,
    cwd: p.cwd,
    env: p.env,
    autoStart: p.autoStart || undefined,
    color: p.color,
    autoRestart: p.autoRestart,
    yolo: p.yolo,
    role: p.role,
    model: p.model,
    effort: p.effort,
    skills: p.skills?.length ? [...p.skills] : undefined,
  }
}

function uniqueGlobalId(raw: Record<string, ProfileEntry>, base: string): string {
  let id = `${base}-global`
  if (!raw[id]) return id
  let n = 2
  while (raw[`${base}-global-${n}`]) n++
  return `${base}-global-${n}`
}

type FormState = {
  id: string
  name: string
  command: string
  args: string
  cwd: string
  color: string
  yolo: boolean
  autoStart: boolean
  autoRestart: boolean
  role: '' | AgentRole
  model: string
  effort: '' | EffortLevel
  skills: string
}

const emptyForm = (): FormState => ({
  id: '',
  name: '',
  command: '',
  args: '',
  cwd: '',
  color: '',
  yolo: false,
  autoStart: false,
  autoRestart: false,
  role: '',
  model: '',
  effort: '',
  skills: '',
})

function entryToForm(id: string, e: ProfileEntry): FormState {
  return {
    id,
    name: e.name ?? '',
    command: e.command,
    args: (e.args ?? []).join(' '),
    cwd: e.cwd ?? '',
    color: e.color ?? '',
    yolo: !!e.yolo,
    autoStart: !!e.autoStart,
    autoRestart: !!e.autoRestart,
    role: e.role ?? '',
    model: e.model ?? '',
    effort: e.effort ?? '',
    skills: (e.skills ?? []).join(', '),
  }
}

/** Monta ProfileEntry completo a partir do form + base (preserva env/discuss/disabled). */
export function formToEntry(form: FormState, base?: ProfileEntry): ProfileEntry {
  const args = form.args.trim() ? form.args.trim().split(/\s+/) : undefined
  const skills = form.skills
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
  const entry: ProfileEntry = {
    ...(base ?? {}),
    command: form.command.trim(),
  }
  // Campos do formulário — undefined limpa opcional; booleans só se true
  entry.name = form.name.trim() || undefined
  entry.args = args
  entry.cwd = form.cwd.trim() || undefined
  entry.color = form.color.trim() || undefined
  entry.yolo = form.yolo || undefined
  entry.autoStart = form.autoStart || undefined
  entry.autoRestart = form.autoRestart || undefined
  entry.role = form.role || undefined
  entry.model = form.model.trim() || undefined
  entry.effort = form.effort || undefined
  entry.skills = skills.length ? skills : undefined
  return entry
}

export function AgentCatalog({ onClose, embedded }: { onClose: () => void; embedded?: boolean }) {
  const profiles = useProject((s) => s.profiles)
  const apply = useProject((s) => s.apply)
  const [raw, setRaw] = useState<Record<string, ProfileEntry>>({})
  const [form, setForm] = useState<FormState>(emptyForm)
  const [editingId, setEditingId] = useState<string | null>(null) // null = novo; string = editando
  const [showForm, setShowForm] = useState(false)

  useEffect(() => {
    let alive = true
    void window.term.invoke('profiles:getGlobal', undefined).then((m) => {
      if (alive) setRaw(m)
    })
    return () => { alive = false }
  }, [])

  const grouped = useMemo(() => {
    const g: Record<Profile['source'], Profile[]> = { preset: [], global: [], project: [] }
    for (const p of profiles) g[p.source].push(p)
    return g
  }, [profiles])

  function openNew() {
    setEditingId(null)
    setForm(emptyForm())
    setShowForm(true)
  }

  function openEdit(id: string) {
    const e = raw[id]
    if (!e) return
    setEditingId(id)
    setForm(entryToForm(id, e))
    setShowForm(true)
  }

  async function save() {
    const rid = (editingId ?? form.id).trim()
    if (!rid || !form.command.trim()) return
    const base = raw[rid]
    const entry = formToEntry(form, base)
    const next = { ...raw, [rid]: entry }
    const s = await window.term.invoke('profiles:setGlobal', { profiles: next })
    setRaw(next)
    apply(s)
    setShowForm(false)
    setForm(emptyForm())
    setEditingId(null)
  }

  async function remove(rid: string) {
    const next = { ...raw }
    delete next[rid]
    const s = await window.term.invoke('profiles:setGlobal', { profiles: next })
    setRaw(next)
    apply(s)
    if (editingId === rid) {
      setShowForm(false)
      setEditingId(null)
      setForm(emptyForm())
    }
  }

  async function duplicateAsGlobal(p: Profile) {
    const newId = uniqueGlobalId(raw, p.id)
    // Preferir entry cru se existir no mapa global; senão reconstruir do Profile
    const entry = raw[p.id] ? { ...raw[p.id] } : profileToEntry(p)
    const next = { ...raw, [newId]: entry }
    const s = await window.term.invoke('profiles:setGlobal', { profiles: next })
    setRaw(next)
    apply(s)
  }

  const set = <K extends keyof FormState>(k: K, v: FormState[K]) =>
    setForm((f) => ({ ...f, [k]: v }))

  const inp = 'rounded bg-zinc-800 px-1 py-0.5 text-xs'
  const lbl = 'text-[10px] text-zinc-500'
  const restrictiveRole = form.role && form.role !== 'executor'
  const showNoLocal = restrictiveRole && form.command && noLocalRoleEnforcement(form.command)
  const showYoloRole = form.yolo && restrictiveRole && form.command && isCodex(form.command)

  const panel = (
      <div
        className={embedded ? 'flex h-full w-full flex-col p-4 text-sm' : 'flex max-h-[85vh] w-[32rem] flex-col rounded border border-zinc-700 bg-zinc-900 p-4 text-sm'}
        onClick={embedded ? undefined : (e) => e.stopPropagation()}
        data-testid="agent-catalog"
      >
        <div className="mb-2 flex items-center justify-between">
          <div className="font-semibold">Agentes</div>
          {!embedded && (
            <button onClick={onClose} className="text-xs text-zinc-400 hover:text-zinc-200">fechar</button>
          )}
        </div>

        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto pr-1">
          {sourceOrder.map((src) => {
            const list = grouped[src]
            // Globais disabled não aparecem no merge — listar também do raw
            const disabledGlobals =
              src === 'global'
                ? Object.entries(raw)
                    .filter(([, e]) => e.disabled)
                    .filter(([id]) => !list.some((p) => p.id === id))
                    .map(([id, e]) => ({
                      id,
                      name: e.name ?? id,
                      command: e.command,
                      args: e.args ?? [],
                      autoStart: !!e.autoStart,
                      color: e.color,
                      yolo: e.yolo,
                      role: e.role,
                      model: e.model,
                      effort: e.effort,
                      skills: e.skills,
                      source: 'global' as const,
                      disabled: true,
                    }))
                : []
            const all = [...list, ...disabledGlobals]
            return (
              <section key={src}>
                <div className="mb-1 flex items-center gap-2 text-[11px] font-medium uppercase tracking-wide text-zinc-500">
                  <span>{sourceLabel[src]}</span>
                  <span className="text-zinc-600">({all.length})</span>
                  {src === 'global' && (
                    <button
                      onClick={openNew}
                      className="ml-auto rounded bg-sky-700 px-1.5 py-0.5 text-[10px] normal-case tracking-normal text-white"
                    >
                      + novo
                    </button>
                  )}
                  {src === 'project' && (
                    <span className="ml-auto normal-case tracking-normal text-zinc-600">
                      edite o maestro.yml
                    </span>
                  )}
                </div>
                {all.length === 0 && (
                  <div className="mb-1 text-xs text-zinc-600">
                    {src === 'global' ? 'nenhum agente global' : '—'}
                  </div>
                )}
                {all.map((p) => (
                  <div key={`${src}-${p.id}`} className="flex items-center gap-2 border-b border-zinc-800/60 py-1">
                    <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: p.color ?? '#6e7681' }} />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="truncate font-medium">{p.name}</span>
                        <span className="text-[10px] text-zinc-500" data-testid={`source-${p.id}`}>
                          {sourceLabel[p.source]}
                        </span>
                        {p.role && (
                          <span className={`text-[10px] ${roleBadgeClass[p.role]}`} data-testid={`role-${p.id}`}>
                            {p.role}
                          </span>
                        )}
                        {p.model && (
                          <span className="rounded bg-zinc-800 px-1 text-[10px] text-zinc-300" data-testid={`model-${p.id}`}>
                            {p.model}
                          </span>
                        )}
                        {p.effort && (
                          <span className="rounded bg-zinc-800 px-1 text-[10px] text-zinc-300" data-testid={`effort-${p.id}`}>
                            {p.effort}
                          </span>
                        )}
                        {p.yolo && (
                          <span
                            className="text-amber-500"
                            title={
                              p.role && p.role !== 'executor' && isCodex(p.command)
                                ? 'yolo suprimido no spawn (conflita com sandbox do role)'
                                : 'todas permissões (yolo)'
                            }
                          >
                            ⚠
                          </span>
                        )}
                        {(p.skills?.length ?? 0) > 0 && (
                          <span className="text-[10px] text-zinc-500" data-testid={`skills-${p.id}`}>
                            {p.skills!.length} skill{p.skills!.length === 1 ? '' : 's'}
                          </span>
                        )}
                        {'disabled' in p && p.disabled && (
                          <span className="text-[10px] text-zinc-500">(desabilitado)</span>
                        )}
                      </div>
                      <div className="truncate text-[10px] text-zinc-600">{p.command}</div>
                    </div>
                    {src === 'global' && (
                      <div className="flex shrink-0 gap-1">
                        <button
                          onClick={() => openEdit(p.id)}
                          className="text-[10px] text-sky-400 hover:text-sky-300"
                        >
                          editar
                        </button>
                        <button
                          onClick={() => void remove(p.id)}
                          className="text-[10px] text-zinc-500 hover:text-red-400"
                        >
                          remover
                        </button>
                      </div>
                    )}
                    {src === 'preset' && (
                      <button
                        onClick={() => void duplicateAsGlobal(p)}
                        className="shrink-0 text-[10px] text-sky-400 hover:text-sky-300"
                      >
                        duplicar como global
                      </button>
                    )}
                  </div>
                ))}
              </section>
            )
          })}
        </div>

        {showForm && (
          <div className="mt-3 border-t border-zinc-700 pt-3" data-testid="agent-form">
            <div className="mb-2 text-xs font-medium text-zinc-300">
              {editingId ? `Editar global: ${editingId}` : 'Novo agente global'}
            </div>
            <div className="grid grid-cols-2 gap-2">
              {!editingId && (
                <label className="col-span-1 flex flex-col gap-0.5">
                  <span className={lbl}>id</span>
                  <input
                    aria-label="id"
                    value={form.id}
                    onChange={(e) => set('id', e.target.value)}
                    placeholder="id"
                    className={inp}
                  />
                </label>
              )}
              <label className="flex flex-col gap-0.5">
                <span className={lbl}>name</span>
                <input aria-label="name" value={form.name} onChange={(e) => set('name', e.target.value)} className={inp} />
              </label>
              <label className="flex flex-col gap-0.5">
                <span className={lbl}>command</span>
                <input
                  aria-label="command"
                  value={form.command}
                  onChange={(e) => set('command', e.target.value)}
                  placeholder="command"
                  className={inp}
                />
              </label>
              <label className="flex flex-col gap-0.5">
                <span className={lbl}>args (espaço)</span>
                <input aria-label="args" value={form.args} onChange={(e) => set('args', e.target.value)} className={inp} />
              </label>
              <label className="flex flex-col gap-0.5">
                <span className={lbl}>cwd</span>
                <input aria-label="cwd" value={form.cwd} onChange={(e) => set('cwd', e.target.value)} className={inp} />
              </label>
              <label className="flex flex-col gap-0.5">
                <span className={lbl}>color</span>
                <input aria-label="color" value={form.color} onChange={(e) => set('color', e.target.value)} className={inp} />
              </label>
              <label className="flex flex-col gap-0.5">
                <span className={lbl}>role</span>
                <select
                  aria-label="role"
                  value={form.role}
                  onChange={(e) => set('role', e.target.value as FormState['role'])}
                  className={inp}
                >
                  <option value="">(nenhum)</option>
                  {ROLES.map((r) => (
                    <option key={r} value={r}>{r}</option>
                  ))}
                </select>
              </label>
              {/* div, não <label>: um <label> envolvendo os DOIS controles do ModelPicker
                  (select + input) dá o texto "model" como accessible name de ambos —
                  getByLabelText('model') passaria a casar com 2 elementos. O input interno
                  já leva aria-label="model" próprio. */}
              <div className="flex flex-col gap-0.5">
                <span className={lbl}>model</span>
                <ModelPicker command={form.command} value={form.model} onChange={(v) => set('model', v)} />
              </div>
              <label className="flex flex-col gap-0.5">
                <span className={lbl}>effort</span>
                <select
                  aria-label="effort"
                  value={form.effort}
                  onChange={(e) => set('effort', e.target.value as FormState['effort'])}
                  className={inp}
                >
                  <option value="">(default da CLI)</option>
                  {EFFORTS.map((e) => (
                    <option key={e} value={e}>{e}</option>
                  ))}
                </select>
              </label>
              <label className="col-span-2 flex flex-col gap-0.5">
                <span className={lbl}>skills (vírgula)</span>
                <input
                  aria-label="skills"
                  value={form.skills}
                  onChange={(e) => set('skills', e.target.value)}
                  className={inp}
                />
              </label>
            </div>
            <div className="mt-2 flex flex-wrap gap-3 text-xs text-zinc-400">
              <label className="flex items-center gap-1" title="inicia o CLI pulando todas as permissões">
                <input
                  type="checkbox"
                  aria-label="yolo"
                  checked={form.yolo}
                  onChange={(e) => set('yolo', e.target.checked)}
                />
                ⚠ yolo
              </label>
              <label className="flex items-center gap-1">
                <input
                  type="checkbox"
                  aria-label="autoStart"
                  checked={form.autoStart}
                  onChange={(e) => set('autoStart', e.target.checked)}
                />
                autoStart
              </label>
              <label className="flex items-center gap-1">
                <input
                  type="checkbox"
                  aria-label="autoRestart"
                  checked={form.autoRestart}
                  onChange={(e) => set('autoRestart', e.target.checked)}
                />
                autoRestart
              </label>
            </div>
            {showNoLocal && (
              <div className="mt-2 text-[11px] text-amber-400">
                role sem enforcement local nesta CLI
              </div>
            )}
            {showYoloRole && (
              <div className="mt-1 text-[11px] text-zinc-500">
                no codex, yolo é suprimido quando o role impõe sandbox
              </div>
            )}
            <div className="mt-3 flex justify-end gap-2">
              <button
                onClick={() => { setShowForm(false); setEditingId(null); setForm(emptyForm()) }}
                className="rounded bg-zinc-800 px-2 py-0.5 text-xs text-zinc-300"
              >
                cancelar
              </button>
              <button onClick={() => void save()} className="rounded bg-sky-600 px-2 py-0.5 text-xs text-white">
                salvar
              </button>
            </div>
          </div>
        )}
      </div>
  )

  if (embedded) return panel
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50" onClick={onClose}>
      {panel}
    </div>
  )
}
