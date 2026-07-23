import type { MediaModality, MediaProviderId, MediaProviderView } from '@shared/media'
import { MEDIA_PROVIDER_IDS, MEDIA_PROVIDER_META } from '@shared/media'
import type { ConfigStore } from '../configStore'
import type { KeyStore } from '../providers/keyStore'

// Namespace dentro do KeyStore compartilhado (mesmo arquivo cifrado dos providers remotos,
// ver @main/providers/keyStore) — ids de provider remoto são randomUUID(), então o prefixo
// "media:" evita qualquer colisão sem exigir um segundo Store/arquivo.
const keyId = (id: MediaProviderId): string => `media:${id}`

// CRUD dos flags de habilitado (settings.mediaProviders, persistido no configStore) +
// delegação da key ao KeyStore (cifrado via safeStorage — nunca em texto plano, nunca
// exposto ao renderer: só o flag hasKey cruza, mesmo molde de ProvidersStore/F9).
export class MediaProvidersStore {
  constructor(private config: ConfigStore, private keys: KeyStore) {}

  private flags(): Partial<Record<MediaProviderId, { enabled?: boolean }>> {
    return this.config.get().settings.mediaProviders ?? {}
  }

  list(): MediaProviderView[] {
    const flags = this.flags()
    return MEDIA_PROVIDER_IDS.map((id) => ({
      ...MEDIA_PROVIDER_META[id],
      enabled: flags[id]?.enabled === true,
      hasKey: this.keys.has(keyId(id)),
    }))
  }

  setEnabled(id: MediaProviderId, enabled: boolean): MediaProviderView[] {
    const next = { ...this.flags(), [id]: { enabled } }
    this.config.set({ settings: { mediaProviders: next } })
    return this.list()
  }

  setKey(id: MediaProviderId, key: string): MediaProviderView[] {
    this.keys.set(keyId(id), key)
    return this.list()
  }

  clearKey(id: MediaProviderId): MediaProviderView[] {
    this.keys.clear(keyId(id))
    return this.list()
  }

  // --- uso interno (main-only, tools MCP) — nunca exposto via IPC/preload ---

  /** habilitado no config E com key cifrada presente — pré-condição p/ usar o provider. */
  isReady(id: MediaProviderId): boolean {
    return this.flags()[id]?.enabled === true && this.keys.has(keyId(id))
  }

  /** key em texto plano (main-only) — usada só para montar a chamada HTTP; NUNCA logar/retornar via json(). */
  reveal(id: MediaProviderId): string | null {
    return this.keys.reveal(keyId(id))
  }

  /** primeiro provider pronto (habilitado + com key) para a modalidade — default quando a tool não recebe `provider`. */
  defaultFor(modality: MediaModality): MediaProviderId | null {
    return MEDIA_PROVIDER_IDS.find((id) => MEDIA_PROVIDER_META[id].modality === modality && this.isReady(id)) ?? null
  }
}
