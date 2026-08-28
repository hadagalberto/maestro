import { useState } from 'react'
import { useSettings } from '../store/settingsStore'

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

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
  // F8 (Harness automático) — CLI/modelo/effort por tipo de task vivem na tela própria
  // TaskHarnessPanel (cockpit → Setup → "Harness por task"), com salvar próprio.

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
