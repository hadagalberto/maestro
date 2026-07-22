import ElectronStore from 'electron-store'
import { randomUUID } from 'node:crypto'
import type { MemoryFact, MemoryData } from '@shared/memory'
import { tokenize } from './relevance'

// mesmo workaround do default-export do ElectronStore usado em pinsStore.ts
const Store = (ElectronStore as unknown as { default?: typeof ElectronStore }).default ?? ElectronStore

const CAP = 1000
const TEXT_MAX = 2000
const TAGS_MAX = 8
const LIMIT_DEFAULT = 20
const LIMIT_MAX = 50

function normalizeTags(tags: string[]): string[] {
  const out: string[] = []
  for (const raw of tags) {
    const t = raw.trim().toLowerCase()
    if (!t || out.includes(t)) continue
    out.push(t)
    if (out.length >= TAGS_MAX) break
  }
  return out
}

// dedup key: mesmo texto após colapsar espaços e normalizar caixa (§4.2).
function dedupKey(text: string): string {
  return text.trim().replace(/\s+/g, ' ').toLowerCase()
}

export class MemoryStore {
  private store = new Store<{ byProject: Record<string, MemoryData> }>({ name: 'maestro-memory' })
  private all(): Record<string, MemoryData> { return this.store.get('byProject') ?? {} }
  private save(root: string, d: MemoryData): void { const all = this.all(); all[root] = d; this.store.set('byProject', all) }

  get(root: string): MemoryData { return this.all()[root] ?? { facts: [] } }

  list(root: string): MemoryFact[] { return [...this.get(root).facts].sort((a, b) => b.ts - a.ts) }

  write(root: string, i: { text: string; tags?: string[]; author: string }): MemoryFact {
    const text = i.text.trim().slice(0, TEXT_MAX)
    if (!text) throw new Error('texto vazio')
    const tags = normalizeTags(i.tags ?? [])
    const d = this.get(root)
    const key = dedupKey(text)
    const existing = d.facts.find((f) => dedupKey(f.text) === key)
    if (existing) {
      const merged: MemoryFact = { ...existing, ts: Date.now(), author: i.author, tags: normalizeTags([...existing.tags, ...tags]) }
      this.save(root, { ...d, facts: d.facts.map((f) => (f.id === existing.id ? merged : f)) })
      return merged
    }
    const fact: MemoryFact = { id: randomUUID(), text, tags, author: i.author, ts: Date.now() }
    this.save(root, { ...d, facts: [...d.facts, fact].slice(-CAP) })
    return fact
  }

  remove(root: string, id: string): void {
    const d = this.get(root)
    this.save(root, { ...d, facts: d.facts.filter((f) => f.id !== id) })
  }

  search(root: string, q: { query?: string; tags?: string[]; limit?: number }): MemoryFact[] {
    let facts = this.list(root)
    if (q.tags && q.tags.length) {
      const wanted = normalizeTags(q.tags)
      facts = facts.filter((f) => wanted.every((t) => f.tags.includes(t)))
    }
    const query = q.query?.trim()
    if (query) {
      const qTokens = [...new Set(tokenize(query))]
      // query sem tokens úteis (só stopwords/tokens curtos) = sem filtro de texto (trata como ausente)
      if (qTokens.length) {
        const scored = facts
          .map((f) => {
            const textTokens = new Set(tokenize(f.text))
            const tagTokens = new Set(f.tags.flatMap((t) => tokenize(t)))
            const score = qTokens.filter((t) => textTokens.has(t) || tagTokens.has(t)).length
            return { fact: f, score }
          })
          .filter((x) => x.score > 0)
        scored.sort((a, b) => (b.score - a.score) || (b.fact.ts - a.fact.ts))
        facts = scored.map((x) => x.fact)
      }
    }
    const limit = Math.min(q.limit ?? LIMIT_DEFAULT, LIMIT_MAX)
    return facts.slice(0, limit)
  }
}
