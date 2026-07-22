import ElectronStore from 'electron-store'
import { randomUUID } from 'node:crypto'
import type { Handoff } from '@shared/queen'

// electron-store v11 é ESM; no build CJS do main o require externalizado devolve o
// namespace do módulo — desembrulhar `.default` (mesmo padrão do PinsStore/QueenStore).
const Store = (ElectronStore as unknown as { default?: typeof ElectronStore }).default ?? ElectronStore

// Decisão provisória F4 §4.4: cap 300 MRU em electron-store (nome maestro-handoffs).
// Caminho de migração anotado: repositório com esta MESMA interface sobre better-sqlite3
// quando o volume (> ~1k) justificar consultas por status.
const CAP = 300

export interface HandoffListFilter {
  missionId?: string
  projectRoot?: string
  to?: string
  limit?: number
}

export class HandoffStore {
  private store = new Store<{ handoffs: Handoff[] }>({ name: 'maestro-handoffs' })
  constructor(private now: () => number = () => Date.now()) {}

  private all(): Handoff[] {
    const raw = this.store.get('handoffs')
    return Array.isArray(raw) ? raw : []
  }

  /** v1: aceito = passou no schema, então createdAt == acceptedAt. */
  add(h: Omit<Handoff, 'id' | 'createdAt' | 'acceptedAt'>): Handoff {
    const ts = this.now()
    const handoff: Handoff = { ...h, id: randomUUID(), createdAt: ts, acceptedAt: ts }
    this.store.set('handoffs', [...this.all(), handoff].slice(-CAP))
    return handoff
  }

  /** MRU (mais recentes primeiro), limit default 20. */
  list(f: HandoffListFilter = {}): Handoff[] {
    let arr = this.all()
    if (f.missionId != null) arr = arr.filter((h) => h.missionId === f.missionId)
    if (f.projectRoot != null) arr = arr.filter((h) => h.projectRoot === f.projectRoot)
    if (f.to != null) arr = arr.filter((h) => h.to === f.to)
    const limit = f.limit ?? 20
    return arr.slice().reverse().slice(0, limit)
  }

  get(id: string): Handoff | null {
    return this.all().find((h) => h.id === id) ?? null
  }
}
