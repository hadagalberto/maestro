import { describe, it, expect, vi } from 'vitest'
import { Mailbox } from './mailbox'
import type { MailMessage } from '@shared/queen'

function fakePersist(initial: Record<string, MailMessage[]> = {}) {
  return { loadMailbox: vi.fn(() => initial), saveMailbox: vi.fn() }
}

describe('Mailbox', () => {
  it('send + inbox', () => {
    const m = new Mailbox(() => 'id1', () => 100)
    m.send({ from: 'a', to: 'b', text: 'oi' })
    const inbox = m.inbox('b')
    expect(inbox).toHaveLength(1)
    expect(inbox[0]).toMatchObject({ from: 'a', to: 'b', text: 'oi', read: false })
  })
  it('unreadOnly filtra lidas', () => {
    let i = 0
    const m = new Mailbox(() => `id${i++}`, () => 1)
    m.send({ from: 'a', to: 'b', text: '1' })
    m.send({ from: 'a', to: 'b', text: '2' })
    const first = m.inbox('b', { markRead: true })
    expect(first).toHaveLength(2)
    expect(m.inbox('b', { unreadOnly: true })).toHaveLength(0)
  })
  it('cap por destinatário', () => {
    let i = 0
    const m = new Mailbox(() => `id${i++}`, () => 1, 3)
    for (let k = 0; k < 5; k++) m.send({ from: 'a', to: 'b', text: String(k) })
    expect(m.inbox('b').length).toBe(3)
  })
  it('persist: construtor hidrata mensagens do load', () => {
    const saved: MailMessage = { id: 'm1', from: 'a', to: 'b', text: 'antes do restart', ts: 1, read: false }
    const m = new Mailbox(() => 'id', () => 1, 200, fakePersist({ b: [saved] }))
    expect(m.inbox('b')).toEqual([saved])
  })
  it('persist: send flusha o snapshot', () => {
    const p = fakePersist()
    const m = new Mailbox(() => 'id1', () => 5, 200, p)
    m.send({ from: 'a', to: 'b', text: 'oi' })
    expect(p.saveMailbox).toHaveBeenCalledWith({ b: [{ id: 'id1', from: 'a', to: 'b', text: 'oi', ts: 5, read: false }] })
  })
  it('persist: markRead flusha com read atualizado', () => {
    const p = fakePersist()
    const m = new Mailbox(() => 'id1', () => 5, 200, p)
    m.send({ from: 'a', to: 'b', text: 'oi' })
    m.inbox('b', { markRead: true })
    const last = p.saveMailbox.mock.calls.at(-1)![0] as Record<string, MailMessage[]>
    expect(last.b[0].read).toBe(true)
  })
  it('persist: cap respeitado no snapshot', () => {
    const p = fakePersist()
    let i = 0
    const m = new Mailbox(() => `id${i++}`, () => 1, 2, p)
    for (let k = 0; k < 5; k++) m.send({ from: 'a', to: 'b', text: String(k) })
    const last = p.saveMailbox.mock.calls.at(-1)![0] as Record<string, MailMessage[]>
    expect(last.b).toHaveLength(2)
    expect(last.b.map((x) => x.text)).toEqual(['3', '4'])
  })
})
