// F8 (App schema+multi) — fontes do catálogo (multi-registry). Tipo compartilhado
// main↔renderer; a lógica pura (default/add/remove/toggle) vive em
// src/main/catalog/registriesConfig.ts, e a fusão de índices em
// src/main/catalog/multiRegistry.ts.

export interface RegistrySourceConfig {
  id: string
  name: string
  url: string
  enabled: boolean
}
