import { test as base, _electron as electron, type ElectronApplication } from '@playwright/test'
import { mkdirSync, realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

type LaunchApp = (userDataDir: string, env?: { MAESTRO_TELEMETRY_CLAUDE_ROOT: string }) => Promise<ElectronApplication>

export const test = base.extend<{ launchApp: LaunchApp }>({
  launchApp: async ({}, use) => {
    const running = new Set<ElectronApplication>()
    try {
      await use(async (userDataDir, overrides) => {
        const home = join(userDataDir, 'home')
        mkdirSync(home, { recursive: true })
        const env: NodeJS.ProcessEnv = {
          HOME: home,
          USERPROFILE: home,
          APPDATA: home,
          LOCALAPPDATA: home,
          XDG_CONFIG_HOME: home,
          XDG_CACHE_HOME: home,
          XDG_DATA_HOME: home,
          GIT_CONFIG_GLOBAL: join(home, 'gitconfig'),
          GIT_CONFIG_NOSYSTEM: '1',
          // Fixture projects without their own .git must stay outside Git discovery.
          GIT_CEILING_DIRECTORIES: realpathSync(tmpdir()),
          ...overrides,
        }
        for (const name of ['PATH', 'PATHEXT', 'SystemRoot', 'ComSpec', 'TEMP', 'TMP', 'TMPDIR', 'DISPLAY', 'XAUTHORITY', 'LANG']) {
          env[name] = process.env[name]
        }
        const app = await electron.launch({
          args: ['.', `--user-data-dir=${userDataDir}`, '--disable-background-networking'],
          env,
          timeout: 20_000,
        })
        running.add(app)
        app.once('close', () => running.delete(app))
        await app.evaluate(async ({ app, dialog, session }) => {
          await app.whenReady()
          dialog.showOpenDialog = async () => ({ canceled: true, filePaths: [] })
          // Block external Chromium and Electron net.fetch traffic. The app can
          // still reach its in-process Queen server and read the bundled registry.
          session.defaultSession.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*'] }, ({ url }, callback) => {
            callback({ cancel: new URL(url).hostname !== '127.0.0.1' })
          })
        })
        return app
      })
    } finally {
      for (const app of running) await app.close()
    }
  },
})
