import { useGrid } from '../store/gridStore'
import { gridDims } from './gridMath'
import { PaneFrame } from './PaneFrame'

// Grid N-panes com colunas automáticas (substitui os layouts fixos posicionais).
// TODOS os PaneFrame são irmãos diretos do mesmo container com key={pane.id} — o
// React reconcilia reorder por insertBefore (move DOM, não remonta o TerminalPane,
// cujo effect é keyed por pane.id). Maximizar não desmonta ninguém: os demais
// ganham `hidden` (listeners de pty:data seguem vivos, buffer segue sendo escrito).
export function DynamicGrid() {
  const panes = useGrid((s) => s.panes)
  const maximizedId = useGrid((s) => s.maximizedId)

  if (panes.length === 0) return null

  const maximized = maximizedId != null && panes.some((p) => p.id === maximizedId)
  const { cols } = gridDims(panes.length)
  const template = maximized ? '1fr' : `repeat(${cols}, minmax(0, 1fr))`

  return (
    <div className="grid h-full w-full" style={{ gridTemplateColumns: template, gridAutoRows: '1fr' }}>
      {panes.map((pane) => (
        <PaneFrame key={pane.id} pane={pane} hidden={maximized && pane.id !== maximizedId} />
      ))}
    </div>
  )
}
