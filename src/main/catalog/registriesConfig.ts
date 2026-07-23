// F8 (App schema+multi) — fontes do catálogo (multi-registry): lógica PURA de
// leitura/mutação da lista (sem I/O — o chamador em src/main/index.ts é que lê/grava via
// ConfigStore). Ver src/main/catalog/multiRegistry.ts para a fusão dos índices.
//
// Retrocompat: `settings.registries` é ADITIVO. Ausente/vazio → effectiveRegistrySources
// reproduz EXATAMENTE o comportamento de antes desta fase (um único RegistryClient
// apontando pro `registryUrl` singular ou DEFAULT_REGISTRY_URL, com merge-com-bundled) —
// ver DEFAULT_SOURCE_ID abaixo, que é o id reservado que o MultiRegistry usa pra saber qual
// fonte recebe esse fallback local.
//
// TESTE LOCAL contra um checkout de E:/source/source/repos/maestro-registry — não precisa
// de servidor HTTP: adicione uma fonte pela aba Fontes do MarketplacePanel com uma url
// `file://` apontando pra RAIZ do repo (onde está o index.json), SEM barra final, ex.:
//   file:///E:/source/source/repos/maestro-registry
// (main/index.ts's fetchTextMulti/fetchBinMulti tratam esse protocolo lendo o arquivo do
// disco em vez de net.fetch; RegistryClient monta `${url}/index.json` e
// `${url}/${item.dir}/${rel}` por conta própria — daí a barra final ser rejeitada aqui.)

import type { RegistrySourceConfig } from '@shared/registries'
import { DEFAULT_REGISTRY_URL } from './registryClient'

// Id reservado da fonte "oficial" — a única que o MultiRegistry funde com o índice bundled
// do app (resources/registry/index.json). Fontes adicionadas pelo usuário nunca recebem
// esse id (addRegistrySource sempre gera um id derivado do nome, distinto deste).
export const DEFAULT_SOURCE_ID = 'default'
const DEFAULT_SOURCE_NAME = 'Maestro (padrão)'

/** Lista efetiva de fontes — o que o MultiRegistry de fato consulta. */
export function effectiveRegistrySources(settings: { registries?: RegistrySourceConfig[]; registryUrl?: string }): RegistrySourceConfig[] {
  if (settings.registries && settings.registries.length > 0) return settings.registries
  return [{ id: DEFAULT_SOURCE_ID, name: DEFAULT_SOURCE_NAME, url: settings.registryUrl || DEFAULT_REGISTRY_URL, enabled: true }]
}

/** Adiciona uma fonte nova. Valida protocolo (http/https, ou file:// só p/ teste local) e
 *  dedup por url; gera um id único derivado do nome (slug). Lança em input inválido. */
export function addRegistrySource(current: RegistrySourceConfig[], input: { name: string; url: string }): RegistrySourceConfig[] {
  const name = input.name.trim()
  if (!name) throw new Error('nome da fonte é obrigatório')
  const url = input.url.trim().replace(/\/+$/, '') // sem trailing slash — RegistryClient monta `${base}/index.json`
  let protocol: string
  try {
    protocol = new URL(url).protocol
  } catch {
    throw new Error('url inválida')
  }
  if (protocol !== 'http:' && protocol !== 'https:' && protocol !== 'file:') {
    throw new Error('url deve começar com http://, https:// ou file:// (teste local)')
  }
  if (current.some((s) => s.url === url)) throw new Error('já existe uma fonte com essa url')
  const id = uniqueId(current, slugify(name))
  return [...current, { id, name, url, enabled: true }]
}

/** Remove por id. Bloqueia remover a última fonte HABILITADA restante — o marketplace
 *  nunca deve ficar sem nenhuma fonte ativa (mesmo espírito do "market nunca abre vazio"
 *  do RegistryClient). Remover uma fonte já desabilitada é sempre permitido. */
export function removeRegistrySource(current: RegistrySourceConfig[], id: string): RegistrySourceConfig[] {
  const target = current.find((s) => s.id === id)
  if (!target) throw new Error(`fonte "${id}" não encontrada`)
  const remaining = current.filter((s) => s.id !== id)
  if (target.enabled && !remaining.some((s) => s.enabled)) {
    throw new Error('mantenha ao menos 1 fonte habilitada')
  }
  return remaining
}

/** Ativa/desativa por id. Mesmo guard de removeRegistrySource: não permite desligar a
 *  última fonte habilitada. */
export function toggleRegistrySource(current: RegistrySourceConfig[], id: string, enabled: boolean): RegistrySourceConfig[] {
  const idx = current.findIndex((s) => s.id === id)
  if (idx < 0) throw new Error(`fonte "${id}" não encontrada`)
  if (!enabled && current[idx].enabled && !current.some((s) => s.id !== id && s.enabled)) {
    throw new Error('mantenha ao menos 1 fonte habilitada')
  }
  const next = [...current]
  next[idx] = { ...next[idx], enabled }
  return next
}

function slugify(name: string): string {
  const s = name.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
  return s || 'fonte'
}

function uniqueId(current: RegistrySourceConfig[], base: string): string {
  if (!current.some((s) => s.id === base)) return base
  let n = 2
  while (current.some((s) => s.id === `${base}-${n}`)) n++
  return `${base}-${n}`
}
