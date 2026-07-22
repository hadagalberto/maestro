import type { MailMessage } from '@shared/queen'
import type { QueenPersist } from './queenStore'

export class Mailbox {
  private byRecipient = new Map<string, MailMessage[]>()
  constructor(
    private ids: () => string = () => crypto.randomUUID(),
    private now: () => number = () => Date.now(),
    private cap = 200,
    private persist?: Pick<QueenPersist, 'loadMailbox' | 'saveMailbox'>,
  ) {
    if (persist) this.byRecipient = new Map(Object.entries(persist.loadMailbox()))
  }

  send(m: { from: string; to: string; text: string }): MailMessage {
    const msg: MailMessage = { id: this.ids(), from: m.from, to: m.to, text: m.text, ts: this.now(), read: false }
    const list = this.byRecipient.get(m.to) ?? []
    list.push(msg)
    while (list.length > this.cap) list.shift()
    this.byRecipient.set(m.to, list)
    this.flush()
    return msg
  }

  inbox(agent: string, opts: { unreadOnly?: boolean; markRead?: boolean } = {}): MailMessage[] {
    const list = this.byRecipient.get(agent) ?? []
    const out = opts.unreadOnly ? list.filter((m) => !m.read) : [...list]
    if (opts.markRead) { for (const m of out) m.read = true; this.flush() }
    return out
  }

  // Falha de escrita não propaga para a tool MCP: persistência é best-effort.
  private flush(): void {
    try { this.persist?.saveMailbox(Object.fromEntries(this.byRecipient)) } catch (e) { console.error('[mailbox] flush', e) }
  }
}
