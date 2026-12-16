import ElectronStore from 'electron-store'
import { safeStorage } from 'electron'

// electron-store v11 é ESM; sob o build CJS do main o `require` externalizado devolve o
// module namespace — desembrulha `.default` (mesmo padrão de configStore.ts/cronStore.ts).
const Store = (ElectronStore as unknown as { default?: typeof ElectronStore }).default ?? ElectronStore

// API keys de providers remotos — NUNCA em texto plano. safeStorage cifra com o cofre do
// SO (DPAPI no Windows, Keychain no macOS, libsecret/kwallet no Linux); persistimos só o
// buffer cifrado (base64) num electron-store DEDICADO (nunca no maestro.json/configStore —
// esse arquivo pode ser sincronizado/commitado por engano, o cofre de key não).
// Sem cofre disponível (ex.: Linux sem keyring) recusamos a gravação: degradar pra texto
// plano violaria o requisito "nunca em texto plano" — a key fica "ausente" no painel.
export interface SafeStorageLike {
  isEncryptionAvailable(): boolean
  getSelectedStorageBackend?(): string
  encryptString(plain: string): Buffer
  decryptString(enc: Buffer): string
}

export class KeyStore {
  private store = new Store<{ keys: Record<string, string> }>({ name: 'maestro-provider-keys' })

  constructor(private safe: SafeStorageLike = safeStorage, private platform = process.platform) {}

  has(id: string): boolean {
    return Boolean((this.store.get('keys') ?? {})[id])
  }

  set(id: string, key: string): void {
    if (!this.safe.isEncryptionAvailable() ||
      (this.platform === 'linux' && this.safe.getSelectedStorageBackend?.() === 'basic_text')) {
      throw new Error('cofre de credenciais do sistema indisponível — não é possível salvar a API key com segurança')
    }
    const enc = this.safe.encryptString(key).toString('base64')
    const cur = this.store.get('keys') ?? {}
    this.store.set('keys', { ...cur, [id]: enc })
  }

  clear(id: string): void {
    const cur = this.store.get('keys') ?? {}
    if (!(id in cur)) return
    const next = { ...cur }
    delete next[id]
    this.store.set('keys', next)
  }

  // Uso interno (roteamento pra fora do processo main) — NUNCA exposto via IPC/preload.
  reveal(id: string): string | null {
    const enc = (this.store.get('keys') ?? {})[id]
    if (!enc) return null
    try { return this.safe.decryptString(Buffer.from(enc, 'base64')) } catch { return null }
  }
}
