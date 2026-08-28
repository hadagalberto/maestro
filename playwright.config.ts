import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  retries: process.env.CI ? 2 : 0,
  // Cada spec sobe uma instância inteira do Electron (Queen numa porta, userData,
  // PTYs, watchers de telemetria). Em paralelo elas disputam esses recursos e falham
  // de forma intermitente — serializar é o que torna a suíte determinística.
  workers: 1,
  use: { trace: 'on-first-retry' },
})
