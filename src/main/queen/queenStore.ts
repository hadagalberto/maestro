import ElectronStore from 'electron-store'
import type { MailMessage } from '@shared/queen'
import type { AgentNode } from './agentTree'

// electron-store v11 é ESM; no build CJS do main o require externalizado devolve o
// namespace do módulo — desembrulhar `.default` (mesmo padrão do configStore).
const Store = (ElectronStore as unknown as { default?: typeof ElectronStore }).default ?? ElectronStore

// Persistência da Queen (decisão provisória: electron-store com caps; quando F4
// introduzir handoffs duráveis com consultas por status, esta interface isola a
// migração p/ SQLite — implementação nova, dados migrados uma vez no boot).
export interface QueenPersist {
  loadMailbox(): Record<string, MailMessage[]>
  saveMailbox(byRecipient: Record<string, MailMessage[]>): void
  loadAgents(): AgentNode[]
  saveAgents(nodes: AgentNode[]): void
}

function isAgentNode(n: unknown): n is AgentNode {
  if (typeof n !== 'object' || n == null) return false
  const a = n as Record<string, unknown>
  return typeof a.id === 'string' && typeof a.name === 'string' && typeof a.command === 'string'
    && (a.status === 'running' || a.status === 'exited') && typeof a.createdAt === 'number'
}

export class QueenStore implements QueenPersist {
  private store = new Store<{ mailbox: Record<string, MailMessage[]>; agents: AgentNode[] }>({ name: 'maestro-queen' })

  loadMailbox(): Record<string, MailMessage[]> {
    const raw = this.store.get('mailbox')
    return raw && typeof raw === 'object' ? raw : {}
  }
  saveMailbox(byRecipient: Record<string, MailMessage[]>): void {
    try { this.store.set('mailbox', byRecipient) } catch (e) { console.error('[queen-store] saveMailbox', e) }
  }
  loadAgents(): AgentNode[] {
    const raw = this.store.get('agents')
    return Array.isArray(raw) ? raw.filter(isAgentNode) : []
  }
  saveAgents(nodes: AgentNode[]): void {
    try { this.store.set('agents', nodes) } catch (e) { console.error('[queen-store] saveAgents', e) }
  }
}
