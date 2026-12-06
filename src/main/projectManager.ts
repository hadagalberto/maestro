import { join } from 'node:path'
import { directoryExists } from '../../bin/project-args.cjs'
import { loadMaestroConfig } from './maestroConfig'
import { MaestroWatcher } from './maestroWatcher'
import { mergeProfiles } from './profileMerge'
import { isTrusted } from './trust'
import { PROFILE_PRESETS } from '@shared/presets'
import type { ConfigStore } from './configStore'
import type { ProjectState } from '@shared/ipc'
import type { ProfileEntry } from '@shared/types'

const MAESTRO_FILE = 'maestro.yml'

export class ProjectDirectoryError extends Error {
  constructor() { super('A pasta do projeto não está acessível. Verifique se ela existe e tente novamente.') }
}

export class ProjectManager {
  private watcher = new MaestroWatcher()
  private projectEntries: Record<string, ProfileEntry> = {}
  private entriesRoot: string | null = null
  private loadRevision = 0
  constructor(private config: ConfigStore, private onChanged: (s: ProjectState) => void) {}

  maestroPath(root: string): string { return join(root, MAESTRO_FILE) }

  async open(root: string, { announce = false } = {}): Promise<ProjectState> {
    if (!directoryExists(root)) throw new ProjectDirectoryError()
    this.config.pushRecentProject(root)
    this.watcher.start(this.maestroPath(root), () => { void this.emit() })
    const state = await this.state()
    if (announce) this.onChanged(state)
    return state
  }

  private async emit(): Promise<void> { this.onChanged(await this.state()) }

  async state(): Promise<ProjectState> {
    const revision = ++this.loadRevision
    const cfg = this.config.get()
    const root = cfg.currentProject
    const global = cfg.globalProfiles as Record<string, ProfileEntry>
    let projectEntries: Record<string, ProfileEntry> = {}
    let problems: ProjectState['problems'] = []
    let hasMaestroFile = false
    let defaultProfile: string | null = null

    if (root) {
      const res = await loadMaestroConfig(this.maestroPath(root))
      if (res.ok === true) { projectEntries = res.profiles; hasMaestroFile = true; defaultProfile = res.defaultProfile ?? null }
      else if (res.ok === false) { problems = res.problems; hasMaestroFile = true }
    }
    if (this.config.get().currentProject !== root) return this.state()
    if (revision === this.loadRevision) {
      this.projectEntries = projectEntries
      this.entriesRoot = root
    }
    const profiles = mergeProfiles(PROFILE_PRESETS, global, projectEntries)
    // defaultProfile inexistente/desabilitado no merge → null (evita botão morto)
    if (defaultProfile && !profiles.some((p) => p.id === defaultProfile)) defaultProfile = null
    const trusted = root ? isTrusted(root, cfg.trust) : true
    return { currentProject: root, recentProjects: cfg.recentProjects, trusted, profiles, problems, hasMaestroFile, defaultProfile }
  }

  effectiveEntries(): Record<string, ProfileEntry> {
    const cfg = this.config.get()
    return { ...PROFILE_PRESETS, ...cfg.globalProfiles, ...(cfg.currentProject === this.entriesRoot ? this.projectEntries : {}) }
  }

  projectEntryIds(): string[] {
    return this.config.get().currentProject === this.entriesRoot ? Object.keys(this.projectEntries) : []
  }

  suggestProfile(): { command: string; args: string[]; stdin: boolean } | null {
    const entries = this.effectiveEntries()
    const candidate = Object.hasOwn(entries, 'claude')
      ? (['claude', entries.claude] as const)
      : Object.entries(entries).find(([, entry]) => entry.discuss)
    if (!candidate) return null
    const [id, entry] = candidate
    const { currentProject, trust } = this.config.get()
    if (currentProject && this.projectEntryIds().includes(id) && !isTrusted(currentProject, trust)) return null
    const discuss = entry.discuss
    if (!discuss || entry.disabled) return null
    return {
      command: entry.command,
      args: [...(entry.args ?? []), ...discuss.argsTemplate],
      stdin: discuss.stdin === true || !discuss.argsTemplate.includes('{{prompt}}'),
    }
  }

  stop(): void { this.watcher.stop() }
}
