// F9 §4 — picker reutilizável de model: alimenta o select com os modelos conhecidos do CLI
// selecionado (providers:detectClis) + os modelos de cada provider remoto/API cadastrado
// (providers:listRemote). Mantém o campo de texto livre ao lado — model continua sendo uma
// string crua repassada ao CLI (harness.ts), a lista só populariza opções conhecidas; nunca
// restringe o valor. DESVIO (F9 §4): o roteamento efetivo para um provider remoto (base
// URL/proxy por model) não existe no harness ainda — selecionar um model "remoto" aqui só
// preenche o texto, sem plumbing de spawn para esse endpoint (fora do escopo: exigiria um
// mecanismo de proxy/injeção de env por provider, tratado como trabalho futuro).

import { useEffect, useState } from 'react'
import type { CliDetection, RemoteProviderView } from '@shared/ipc'

function cliKind(command: string): string {
  return (command.split(/[\\/]/).pop() ?? command).replace(/\.(exe|cmd|bat|ps1)$/i, '').toLowerCase()
}

export function ModelPicker({ command, value, onChange }: { command: string; value: string; onChange: (v: string) => void }) {
  const [clis, setClis] = useState<CliDetection[]>([])
  const [remotes, setRemotes] = useState<RemoteProviderView[]>([])

  useEffect(() => {
    let alive = true
    // Array.isArray: hosts de teste que mockam window.term.invoke de forma genérica (ex.:
    // devolvendo um objeto de estado p/ qualquer canal não reconhecido) não devem quebrar
    // este picker — degrada silenciosamente para "sem sugestões" (só o texto livre continua).
    void window.term.invoke('providers:detectClis', undefined)
      .then((l) => { if (alive && Array.isArray(l)) setClis(l) })
      .catch(() => {})
    void window.term.invoke('providers:listRemote', undefined)
      .then((l) => { if (alive && Array.isArray(l)) setRemotes(l) })
      .catch(() => {})
    return () => { alive = false }
  }, [])

  const kind = cliKind(command)
  const cliModels = clis.find((c) => c.cli === kind)?.models ?? []
  const known = new Set([...cliModels, ...remotes.flatMap((r) => r.models)])
  const selectValue = value !== '' && known.has(value) ? value : '__custom__'

  return (
    <div className="flex flex-col gap-1">
      {/* aria-label="sugestões" (não "model"): getByLabelText('model') do form (AgentCatalog)
          precisa casar só com o input de texto livre abaixo — o algoritmo de accessible name
          (aria-label, title, <label>) faz match por substring, então a string aqui não pode
          conter "model". Selecionável também via data-testid nos testes. */}
      <select
        data-testid="model-picker-select"
        aria-label="sugestões"
        value={selectValue}
        onChange={(e) => { if (e.target.value !== '__custom__') onChange(e.target.value) }}
        className="rounded bg-zinc-800 px-1 py-0.5 text-xs"
      >
        <option value="__custom__">(personalizado)</option>
        {cliModels.length > 0 && (
          <optgroup label={kind || 'CLI'}>
            {cliModels.map((m) => <option key={m} value={m}>{m}</option>)}
          </optgroup>
        )}
        {remotes.filter((r) => r.models.length > 0).map((r) => (
          <optgroup key={r.id} label={r.name}>
            {r.models.map((m) => <option key={`${r.id}-${m}`} value={m}>{m}</option>)}
          </optgroup>
        ))}
      </select>
      <input
        aria-label="model"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder="model (texto livre)"
        className="rounded bg-zinc-800 px-1 py-0.5 text-xs"
      />
    </div>
  )
}
