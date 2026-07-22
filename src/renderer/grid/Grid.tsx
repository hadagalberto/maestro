import { useGrid, LAYOUT_CAPACITY } from '../store/gridStore'
import { TwoPane } from './TwoPane'
import { ThreePane } from './ThreePane'
import { QuadPane } from './QuadPane'

export function Grid() {
  const layout = useGrid((s) => s.activeLayout)
  const panes = useGrid((s) => s.panes)
  const hidden = panes.length - LAYOUT_CAPACITY[layout]
  return (
    <div className="relative h-full w-full">
      {layout === 'two' ? <TwoPane panes={panes} /> : layout === 'three' ? <ThreePane panes={panes} /> : <QuadPane panes={panes} />}
      {hidden > 0 && (
        <div className="absolute bottom-2 right-2 z-30 rounded bg-amber-800/90 px-2 py-1 text-xs text-white">
          {hidden} terminal(is) fora do grid — feche panes ou aguarde o grid dinâmico
        </div>
      )}
    </div>
  )
}
