import { useState } from 'react'
import { useSettings } from '../store/settingsStore'

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

export function SettingsPanel({ onClose }: { onClose: () => void }) {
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

  async function save() {
    await patch({
      fontFamily: fontFamily.trim() || settings.fontFamily,
      fontSize: clamp(Number(fontSize) || settings.fontSize, 8, 32),
      scrollback: clamp(Number(scrollback) || settings.scrollback, 1000, 100000),
      theme,
      queenPort: clamp(Number(queenPort) || settings.queenPort, 0, 65535),
      registryUrl: registryUrl.trim(),
      telemetry,
    })
    onClose()
  }

  const row = 'flex items-center gap-2 py-1'
  const lbl = 'w-28 text-xs text-zinc-400'
  const inp = 'flex-1 rounded bg-zinc-800 px-1 py-0.5'
  return (
    <div className="absolute inset-0 z-50 flex items-center justify-center bg-black/50" onClick={onClose}>
      <div className="w-96 rounded border border-zinc-700 bg-zinc-900 p-4 text-sm" onClick={(e) => e.stopPropagation()}>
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
        <div className="mt-3 flex justify-end gap-2">
          <button onClick={onClose} className="rounded bg-zinc-800 px-2 py-0.5 text-xs text-zinc-300">cancelar</button>
          <button onClick={save} className="rounded bg-sky-600 px-2 py-0.5 text-xs text-white">salvar</button>
        </div>
      </div>
    </div>
  )
}
