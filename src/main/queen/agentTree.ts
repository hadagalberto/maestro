import type { AgentRole } from '@shared/types'
import type { QueenPersist } from './queenStore'

export type AgentStatus = 'running' | 'exited'
export interface AgentNode {
  id: string
  name: string
  command: string
  parentId?: string
  role?: AgentRole
  status: AgentStatus
  exitCode?: number
  createdAt: number
}
export interface AgentTreeNode extends AgentNode { children: AgentTreeNode[] }
export type AwaitResult = { exitCode: number } | 'timeout' | 'gone'

export class AgentTree {
  private nodes = new Map<string, AgentNode>()
  private waiters = new Map<string, ((r: AwaitResult) => void)[]>()
  constructor(private now: () => number = () => Date.now(), private persist?: Pick<QueenPersist, 'loadAgents' | 'saveAgents'>) {
    for (const n of persist?.loadAgents() ?? []) {
      // processos não sobrevivem ao restart: running → exited (exitCode indefinido);
      // panes restaurados sobrescrevem via pty:create → open() de volta a running.
      this.nodes.set(n.id, n.status === 'running' ? { ...n, status: 'exited' } : n)
    }
  }

  open(n: { id: string; name: string; command: string; parentId?: string; role?: AgentRole }): void {
    this.nodes.set(n.id, {
      id: n.id,
      name: n.name,
      command: n.command,
      parentId: n.parentId,
      role: n.role,
      status: 'running',
      createdAt: this.now(),
    })
    this.flush()
  }

  close(id: string): void {
    this.nodes.delete(id)
    this.resolveWaiters(id, 'gone')
    this.flush()
  }

  markExited(id: string, code: number): { parentId?: string } | null {
    const n = this.nodes.get(id)
    if (!n) return null
    n.status = 'exited'; n.exitCode = code
    this.resolveWaiters(id, { exitCode: code })
    this.flush()
    return { parentId: n.parentId }
  }

  private resolveWaiters(id: string, result: AwaitResult): void {
    const waiters = this.waiters.get(id)
    this.waiters.delete(id)
    for (const resolve of waiters ?? []) resolve(result)
  }

  // Persistência best-effort com cap 500 MRU (Map preserva ordem de inserção).
  private flush(): void {
    try { this.persist?.saveAgents([...this.nodes.values()].slice(-500)) } catch (e) { console.error('[agent-tree] flush', e) }
  }

  get(id: string): AgentNode | undefined { return this.nodes.get(id) }

  /** Lista achatada (sem hierarquia) de todos os nós vivos — StatusService (F8) precisa
   *  enumerar TODOS os panes (para orphanPanes/lifecycle), não só a árvore pai→filho. */
  all(): AgentNode[] { return [...this.nodes.values()] }

  /** Role do nó vivo. `undefined` = sem role (sem filtro). NÃO distingue nó ausente — use `get(id)`. */
  roleOf(id: string): AgentRole | undefined { return this.nodes.get(id)?.role }

  tree(): AgentTreeNode[] {
    const ids = new Set(this.nodes.keys())
    const byParent = new Map<string | undefined, AgentNode[]>()
    for (const n of this.nodes.values()) {
      const key = n.parentId && ids.has(n.parentId) ? n.parentId : undefined
      const list = byParent.get(key) ?? []
      list.push(n); byParent.set(key, list)
    }
    const visited = new Set<string>()
    const build = (n: AgentNode): AgentTreeNode => {
      if (visited.has(n.id)) return { ...n, children: [] }
      visited.add(n.id)
      return { ...n, children: (byParent.get(n.id) ?? []).map(build) }
    }
    return (byParent.get(undefined) ?? []).map(build)
  }

  awaitExit(id: string, timeoutMs: number): Promise<AwaitResult> {
    const n = this.nodes.get(id)
    if (!n) return Promise.resolve('gone')
    if (n.status === 'exited') return Promise.resolve({ exitCode: n.exitCode ?? 0 })
    return new Promise<AwaitResult>((resolve) => {
      const list = this.waiters.get(id) ?? []
      const wrap = (r: AwaitResult) => {
        clearTimeout(timer)
        const arr = this.waiters.get(id)
        if (arr) {
          const i = arr.indexOf(wrap)
          if (i >= 0) arr.splice(i, 1)
          if (!arr.length) this.waiters.delete(id)
        }
        resolve(r)
      }
      const timer = setTimeout(() => wrap('timeout'), timeoutMs)
      list.push(wrap); this.waiters.set(id, list)
    })
  }
}
