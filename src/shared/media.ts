// Mídia — geração de imagem/vídeo/voz como tools MCP na Queen (molde do Overclock: a API
// key fica cifrada no main via safeStorage — ver KeyStore em @main/providers/keyStore —
// nunca em texto plano, nunca cruza pro renderer; o painel só recebe hasKey).

export type MediaModality = 'image' | 'video' | 'audio'

export type MediaProviderId = 'imageGoogle' | 'imageOpenai' | 'videoReplicate' | 'audioElevenlabs'

export const MEDIA_PROVIDER_IDS: readonly MediaProviderId[] = [
  'imageGoogle', 'imageOpenai', 'videoReplicate', 'audioElevenlabs',
]

export interface MediaProviderMeta {
  id: MediaProviderId
  modality: MediaModality
  label: string
  tool: string   // nome da tool MCP que consome este provider
}

export const MEDIA_PROVIDER_META: Readonly<Record<MediaProviderId, MediaProviderMeta>> = {
  imageGoogle: { id: 'imageGoogle', modality: 'image', label: 'Google (Gemini)', tool: 'image_generate' },
  imageOpenai: { id: 'imageOpenai', modality: 'image', label: 'OpenAI (Images)', tool: 'image_generate' },
  videoReplicate: { id: 'videoReplicate', modality: 'video', label: 'Replicate', tool: 'video_generate' },
  audioElevenlabs: { id: 'audioElevenlabs', modality: 'audio', label: 'ElevenLabs', tool: 'audio_generate' },
}

// Metadados persistidos (settings.mediaProviders[id]) — só o flag; a key vive no KeyStore.
export interface MediaProviderConfig {
  enabled?: boolean
}

// Shape devolvido ao renderer/painel: metadados + enabled + hasKey (a key NUNCA volta).
export interface MediaProviderView extends MediaProviderMeta {
  enabled: boolean
  hasKey: boolean
}
