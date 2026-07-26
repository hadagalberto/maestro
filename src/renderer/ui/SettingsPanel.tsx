import { useMemo, useState } from 'react'
import { useSettings } from '../store/settingsStore'
import type { EffortLevel } from '@shared/types'
import { TASK_TYPES, type TaskType } from '@shared/taskTypes'
import { effectiveHarness, MODEL_TIERS, type ModelTier, type HarnessEntryOverride } from '@shared/harnessTable'

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

// F8 (Harness automático) — H6: seção de edição da tabela tipo→harness. Duplicar a escala de
// effort aqui (em vez de importar de harnessTable.ts, que não a exporta) segue o mesmo padrão
// já usado no resto do repo (ex.: effortSchema em schemas.ts) — são só os 5 rótulos do dial.
const EFFORT_LEVELS: readonly EffortLevel[] = ['minimal', 'low', 'medium', 'high', 'xhigh']

function parseCsv(s: string): string[] {
  return s.split(',').map((x) => x.trim()).filter(Boolean)
}

function slugLabel(label: string): string {
  return label.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'gate'
}

export function SettingsPanel({ onClose, embedded }: { onClose: () => void; embedded?: boolean }) {
  const settings = useSettings((s) => s.settings)
  const patch = useSettings((s) => s.patch)
  const [fontFamily, setFontFamily] = useState(settings.fontFamily)
  const [fontSize, setFontSize] = useState(String(settings.fontSize))
  const [scrollback, setScrollback] = useState(String(settings.scrollback))
  const [theme, setTheme] = useState(settings.theme)
  const [queenPort, setQueenPort] = useState(String(settings.queenPort))
  const [registryUrl, setRegistryUrl] = useState(settings.registryUrl ?? '')
  // F7 §4.13: configs antigos (schemaVersion anterior) não têm a chave — default ligado.
  const [telemetry, setTelemetry] = useState(settings.telemetry ?? true)
  // F9 (Config Geral): LLM padrão do orquestrador + low-gpu — opcionais, sem default (vazio = sem override).
  const [orchestratorModel, setOrchestratorModel] = useState(settings.orchestratorModel ?? '')
  const [lowGpu, setLowGpu] = useState(settings.lowGpu ?? false)
  // F8 (Painel + badge): faixa de currentStep no rodapé do pane — ligada por padrão.
  const [showStepBar, setShowStepBar] = useState(settings.showStepBar ?? true)
  // F8 (Harness automático) — liga/desliga + classificador + override da tabela por tipo.
  // Aditivo, default desligado/heurística (mesma convenção de telemetry/showStepBar acima).
  const [harnessEnabled, setHarnessEnabled] = useState(settings.autoHarness?.enabled ?? false)
  const [harnessClassifier, setHarnessClassifier] = useState<'heuristica' | 'llm'>(settings.autoHarness?.classifier ?? 'heuristica')
  const [harnessOverride, setHarnessOverride] = useState<Partial<Record<TaskType, HarnessEntryOverride>>>(settings.harnessOverride ?? {})
  const harnessTable = useMemo(() => effectiveHarness(harnessOverride), [harnessOverride])

  function patchHarnessType(type: TaskType, p: HarnessEntryOverride) {
    setHarnessOverride((cur) => ({ ...cur, [type]: { ...cur[type], ...p } }))
  }
  function resetHarnessType(type: TaskType) {
    setHarnessOverride((cur) => {
      const next = { ...cur }
      delete next[type]
      return next
    })
  }
  function resetHarnessAll() {
    setHarnessOverride({})
  }

  async function save() {
    await patch({
      fontFamily: fontFamily.trim() || settings.fontFamily,
      fontSize: clamp(Number(fontSize) || settings.fontSize, 8, 32),
      scrollback: clamp(Number(scrollback) || settings.scrollback, 1000, 100000),
      theme,
      queenPort: clamp(Number(queenPort) || settings.queenPort, 0, 65535),
      registryUrl: registryUrl.trim(),
      telemetry,
      orchestratorModel: orchestratorModel.trim(),
      lowGpu,
      showStepBar,
      autoHarness: { enabled: harnessEnabled, classifier: harnessClassifier },
      harnessOverride,
    })
    // embedded (SettingsCockpit): salvar não fecha o cockpit — só o botão × da cockpit fecha.
    if (!embedded) onClose()
  }

  // F9: referência read-only — espelha só os bindings globais REAIS de App.tsx (onKey).
  // Não listar atalhos inventados; ao adicionar um novo global ali, atualize esta lista.
  const SHORTCUTS: { keys: string; action: string }[] = [
    { keys: 'Ctrl/Cmd+P', action: 'buscar arquivo (file finder)' },
    { keys: 'Ctrl/Cmd+Shift+F', action: 'buscar nos arquivos do projeto' },
    { keys: 'Ctrl/Cmd+T', action: 'novo terminal (perfil padrão do projeto)' },
  ]

  const row = 'flex items-center gap-2 py-1'
  const lbl = 'w-28 text-xs text-zinc-400'
  const inp = 'flex-1 rounded bg-zinc-800 px-1 py-0.5'

  const panel = (
    <div
      className={embedded ? 'h-full w-full overflow-y-auto p-4 text-sm' : 'w-96 rounded border border-zinc-700 bg-zinc-900 p-4 text-sm'}
      onClick={embedded ? undefined : (e) => e.stopPropagation()}
      data-testid="settings-panel"
    >
        <div className="mb-2 font-semibold">Settings</div>
        <div className={row}>
          <span className={lbl}>Fonte</span>
          <input aria-label="fontFamily" value={fontFamily} onChange={(e) => setFontFamily(e.target.value)} className={inp} />
        </div>
        <div className={row}>
          <span className={lbl}>Tamanho</span>
          <input aria-label="fontSize" type="number" min={8} max={32} value={fontSize} onChange={(e) => setFontSize(e.target.value)} className={inp} />
        </div>
        <div className={row} title="aplica a novos terminais (mutar em runtime truncaria o buffer)">
          <span className={lbl}>Scrollback</span>
          <input aria-label="scrollback" type="number" min={1000} max={100000} value={scrollback} onChange={(e) => setScrollback(e.target.value)} className={inp} />
          <span className="text-[10px] text-zinc-500">novos terminais</span>
        </div>
        <div className={row}>
          <span className={lbl}>Tema</span>
          <select aria-label="theme" value={theme} onChange={(e) => setTheme(e.target.value as typeof theme)} className={inp}>
            <option value="system">system</option>
            <option value="light">light</option>
            <option value="dark">dark</option>
          </select>
        </div>
        <div className={row} title="requer reiniciar o app">
          <span className={lbl}>Porta da Queen</span>
          <input aria-label="queenPort" type="number" min={0} max={65535} value={queenPort} onChange={(e) => setQueenPort(e.target.value)} className={inp} />
          <span className="text-[10px] text-zinc-500">requer reiniciar</span>
        </div>
        <div className={row}>
          <span className={lbl}>Registry URL</span>
          <input
            aria-label="registryUrl"
            value={registryUrl}
            onChange={(e) => setRegistryUrl(e.target.value)}
            placeholder="raw.githubusercontent.com/hadagalberto/maestro-registry/main"
            className={inp}
          />
          <span className="text-[10px] text-zinc-500">vazio = padrão</span>
        </div>
        <div className={row}>
          <span className={lbl}>Telemetria</span>
          <input
            aria-label="telemetry"
            type="checkbox"
            checked={telemetry}
            onChange={(e) => setTelemetry(e.target.checked)}
          />
          <span className="text-[10px] text-zinc-500">custo/tokens por pane</span>
        </div>
        <div className={row} title="usado quando o maestro (squad) ou agent_invoke não especificam um model">
          <span className={lbl}>LLM do orquestrador</span>
          <input
            aria-label="orchestratorModel"
            value={orchestratorModel}
            onChange={(e) => setOrchestratorModel(e.target.value)}
            placeholder="ex: claude-opus-4"
            className={inp}
          />
          <span className="text-[10px] text-zinc-500">vazio = model do próprio agente</span>
        </div>
        <div className={row} title="desliga o renderer WebGL dos terminais e animações de fundo da UI">
          <span className={lbl}>Modo low-GPU</span>
          <input
            aria-label="lowGpu"
            type="checkbox"
            checked={lowGpu}
            onChange={(e) => setLowGpu(e.target.checked)}
          />
          <span className="text-[10px] text-zinc-500">máquinas fracas/sem GPU</span>
        </div>
        <div className={row} title="faixa fina no rodapé do pane com o passo atual detectado (heurístico)">
          <span className={lbl}>Faixa de passo</span>
          <input
            aria-label="showStepBar"
            type="checkbox"
            checked={showStepBar}
            onChange={(e) => setShowStepBar(e.target.checked)}
          />
          <span className="text-[10px] text-zinc-500">rodapé do pane</span>
        </div>

        <div className="mt-3 border-t border-zinc-800 pt-2">
          <div className="mb-1 flex items-center justify-between">
            <div className="text-xs font-semibold text-zinc-400">Harness automático</div>
            <button
              type="button"
              data-testid="harness-reset-all"
              onClick={resetHarnessAll}
              className="text-[10px] text-zinc-500 underline"
            >
              restaurar padrão
            </button>
          </div>
          <div className={row} title="classifica o intake/briefing e resolve model/effort pela tabela quando a invocação não especifica um">
            <span className={lbl}>Habilitado</span>
            <input
              aria-label="harnessEnabled"
              type="checkbox"
              checked={harnessEnabled}
              onChange={(e) => setHarnessEnabled(e.target.checked)}
            />
            <span className="text-[10px] text-zinc-500">liga a classificação automática de tarefa</span>
          </div>
          <div className={row}>
            <span className={lbl}>Classificador</span>
            <select
              aria-label="harnessClassifier"
              value={harnessClassifier}
              onChange={(e) => setHarnessClassifier(e.target.value as 'heuristica' | 'llm')}
              className={inp}
            >
              <option value="heuristica">heurística</option>
              <option value="llm">llm</option>
            </select>
          </div>
          <div className="mt-2 overflow-x-auto">
            <table className="w-full text-left text-[10px]" data-testid="harness-table">
              <thead>
                <tr className="text-zinc-500">
                  <th className="pr-1 font-normal">tipo</th>
                  <th className="pr-1 font-normal">tier</th>
                  <th className="pr-1 font-normal">floor</th>
                  <th className="pr-1 font-normal">ceil</th>
                  <th className="pr-1 font-normal">skills</th>
                  <th className="pr-1 font-normal">gates</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {TASK_TYPES.map((type) => {
                  const entry = harnessTable[type]
                  return (
                    <tr key={type} data-testid={`harness-row-${type}`}>
                      <td className="pr-1 py-0.5 font-mono text-zinc-300">{type}</td>
                      <td className="pr-1">
                        <select
                          aria-label={`harness-tier-${type}`}
                          value={entry.tier}
                          onChange={(e) => patchHarnessType(type, { tier: e.target.value as ModelTier })}
                          className="rounded bg-zinc-800 px-0.5"
                        >
                          {MODEL_TIERS.map((t) => <option key={t} value={t}>{t}</option>)}
                        </select>
                      </td>
                      <td className="pr-1">
                        <select
                          aria-label={`harness-floor-${type}`}
                          value={entry.effortFloor}
                          onChange={(e) => patchHarnessType(type, { effortFloor: e.target.value as EffortLevel })}
                          className="rounded bg-zinc-800 px-0.5"
                        >
                          {EFFORT_LEVELS.map((l) => <option key={l} value={l}>{l}</option>)}
                        </select>
                      </td>
                      <td className="pr-1">
                        <select
                          aria-label={`harness-ceil-${type}`}
                          value={entry.effortCeil}
                          onChange={(e) => patchHarnessType(type, { effortCeil: e.target.value as EffortLevel })}
                          className="rounded bg-zinc-800 px-0.5"
                        >
                          {EFFORT_LEVELS.map((l) => <option key={l} value={l}>{l}</option>)}
                        </select>
                      </td>
                      <td className="pr-1">
                        <input
                          aria-label={`harness-skills-${type}`}
                          value={entry.skills.join(', ')}
                          onChange={(e) => patchHarnessType(type, { skills: parseCsv(e.target.value) })}
                          className="w-24 rounded bg-zinc-800 px-1"
                        />
                      </td>
                      <td className="pr-1">
                        <input
                          aria-label={`harness-gates-${type}`}
                          value={entry.gates.map((g) => g.label).join(', ')}
                          onChange={(e) => patchHarnessType(type, {
                            gates: parseCsv(e.target.value).map((label) => ({ id: `${type}-${slugLabel(label)}`, label })),
                          })}
                          className="w-24 rounded bg-zinc-800 px-1"
                        />
                      </td>
                      <td>
                        <button
                          type="button"
                          data-testid={`harness-reset-${type}`}
                          onClick={() => resetHarnessType(type)}
                          className="text-zinc-500 underline"
                        >
                          restaurar
                        </button>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>

        <div className="mt-3 border-t border-zinc-800 pt-2">
          <div className="mb-1 text-xs font-semibold text-zinc-400">Atalhos</div>
          <ul aria-label="shortcuts-reference" className="space-y-0.5">
            {SHORTCUTS.map((s) => (
              <li key={s.keys} className="flex items-center gap-2 text-[11px] text-zinc-400">
                <span className="w-32 shrink-0 rounded bg-zinc-800 px-1 py-0.5 text-center font-mono text-zinc-300">{s.keys}</span>
                <span>{s.action}</span>
              </li>
            ))}
          </ul>
        </div>

        <div className="mt-3 flex justify-end gap-2">
          {!embedded && (
            <button onClick={onClose} className="rounded bg-zinc-800 px-2 py-0.5 text-xs text-zinc-300">cancelar</button>
          )}
          <button onClick={save} className="rounded bg-sky-600 px-2 py-0.5 text-xs text-white">salvar</button>
        </div>
    </div>
  )

  if (embedded) return panel
  return (
    <div className="absolute inset-0 z-50 flex items-center justify-center bg-black/50" onClick={onClose}>
      {panel}
    </div>
  )
}
