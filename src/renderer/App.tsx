import { useEffect, useRef, useState } from 'react'
import { Sidebar } from './ui/Sidebar'
import { Toolbar } from './ui/Toolbar'
import { ProjectBar } from './ui/ProjectBar'
import { RestrictedBanner } from './ui/RestrictedBanner'
import { MaestroProblems } from './ui/MaestroProblems'
import { DiscussionsButton } from './ui/DiscussionsButton'
import { NewDiscussionModal } from './ui/NewDiscussionModal'
import { DiscussionList } from './ui/DiscussionList'
import { DiscussionView } from './ui/DiscussionView'
import { QueenPanel } from './ui/QueenPanel'
import { GitPanel } from './ui/GitPanel'
import { FileFinder } from './ui/FileFinder'
import { SearchPanel } from './ui/SearchPanel'
import { FileViewer } from './ui/FileViewer'
import { PinsPanel } from './ui/PinsPanel'
import { MemoryPanel } from './ui/MemoryPanel'
import { TasksPanel } from './ui/TasksPanel'
import { SettingsPanel } from './ui/SettingsPanel'
import { SkillsPanel } from './ui/SkillsPanel'
import { MarketplacePanel } from './ui/MarketplacePanel'
import { CatalogPanel } from './ui/CatalogPanel'
import { RecipesPanel } from './ui/RecipesPanel'
import { ProvidersPanel } from './ui/ProvidersPanel'
import { MediaPanel } from './ui/MediaPanel'
import { HistoryPanel } from './ui/HistoryPanel'
import { OrchestrationPanel } from './ui/OrchestrationPanel'
import { MissionWizard } from './ui/MissionWizard'
import { Grid } from './grid/Grid'
import { useGrid } from './store/gridStore'
import { useProject } from './store/projectStore'
import { useDiscussions } from './store/discussionStore'
import { usePins } from './store/pinsStore'
import { useMemory } from './store/memoryStore'
import { useMissions } from './store/missionStore'
import { useSettings } from './store/settingsStore'
import { useTelemetry } from './store/telemetryStore'
import { useStatus } from './store/statusStore'
import { resumeIdFromSessionFile } from './cli/resume'
import { mountQueenBridge } from './queen/queenBridge'
import { loadQueenEnv } from './queen/queenInfo'
import { paneFromProfile, resolveActiveMission } from './missions/paneFromProfile'
import type { AppConfig, PaneConfig } from '@shared/types'
import type { Profile, ProjectState } from '@shared/ipc'

export function App() {
  const panes = useGrid((s) => s.panes)
  const addPane = useGrid((s) => s.addPane)
  const hydrated = useRef(false)
  const project = useProject()
  const autoStarted = useRef<Set<string>>(new Set())
  const prevProject = useRef<string | null>(null)
  const [switchPrompt, setSwitchPrompt] = useState<{ oldIds: string[] } | null>(null)
  const [showModal, setShowModal] = useState(false)
  const [openId, setOpenId] = useState<string | null>(null)
  const [showDiscussions, setShowDiscussions] = useState(false)
  const [showQueen, setShowQueen] = useState(false)
  const [showGit, setShowGit] = useState(false)
  const [showFinder, setShowFinder] = useState(false)
  const [showSearch, setShowSearch] = useState(false)
  const [showPins, setShowPins] = useState(false)
  const [showMemory, setShowMemory] = useState(false)
  const [showTasks, setShowTasks] = useState(false)
  const [showSettings, setShowSettings] = useState(false)
  const [showSkills, setShowSkills] = useState(false)
  const [showMarketplace, setShowMarketplace] = useState(false)
  const [showCatalog, setShowCatalog] = useState(false)
  const [showRecipes, setShowRecipes] = useState(false)
  const [showProviders, setShowProviders] = useState(false)
  const [showMedia, setShowMedia] = useState(false)
  const [showHistory, setShowHistory] = useState(false)
  const [showOrchestration, setShowOrchestration] = useState(false)
  // F8 §4.14 — "usar" no cardápio abre uma instância própria do wizard pré-seleccionada
  // com a receita (distinta da instância que o MissionSidebar abre via "+ Nova Missão").
  const [wizardRecipeId, setWizardRecipeId] = useState<string | null>(null)
  const [pickerOpen, setPickerOpen] = useState(false)
  const [taskNotify, setTaskNotify] = useState(true)
  const refreshDiscussions = useDiscussions((s) => s.refresh)
  // F9 (Config Geral): settings.lowGpu marca o root — index.css usa a classe pra matar
  // animações/transições de fundo em máquinas fracas/sem GPU (TerminalPane cuida do WebGL).
  const lowGpu = useSettings((s) => s.settings.lowGpu)

  useEffect(() => {
    void (async () => {
      const cfg: AppConfig = await window.term.invoke('config:get', undefined)
      setTaskNotify(cfg.settings.taskNotify ?? true)
      useSettings.getState().hydrate(cfg.settings)
      cfg.panes.forEach(addPane)
      await useProject.getState().hydrate()
      await loadQueenEnv()
      void useMissions.getState().refresh()
      void useTelemetry.getState().hydrate()
      void useStatus.getState().hydrate()
      hydrated.current = true
    })()
    const offProject = window.term.on('project:changed', (s: ProjectState) => useProject.getState().apply(s))
    const offQueen = mountQueenBridge()
    const offPins = window.term.onPinsChanged(() => void usePins.getState().refresh())
    const offMemory = window.term.onMemoryChanged(() => void useMemory.getState().refresh())
    const offMissions = window.term.onMissionsChanged(() => void useMissions.getState().refresh())
    const offTelemetry = window.term.onTelemetryChanged((s) => {
      useTelemetry.getState().apply(s)
      // captura o id de sessão do claude bindado pela telemetria → persiste no pane
      // p/ o restore retomar a conversa (--resume). Idempotente no store.
      for (const t of Object.values(s)) {
        const id = resumeIdFromSessionFile(t.source, t.sessionFile)
        if (id) useGrid.getState().setResumeId(t.paneId, id)
      }
    })
    // F8 (Painel + badge) — cockpit ao vivo: push debounced (~500ms) do StatusService,
    // mesmo par hydrate+apply de onTelemetryChanged acima.
    const offStatus = window.term.onStatusChanged((s) => useStatus.getState().apply(s))
    return () => { offProject(); offQueen(); offPins(); offMemory(); offMissions(); offTelemetry(); offStatus() }
  }, [addPane])

  useEffect(() => {
    autoStarted.current = new Set()
    const prev = prevProject.current
    prevProject.current = project.currentProject
    // troca de projeto: limpa seleção de missão e re-hidrata missões do root novo
    useMissions.getState().setActive(null)
    void useMissions.getState().refresh()
    // trocou de projeto com terminais abertos → pergunta o que fazer com os antigos
    // (snapshot ANTES do autoStart do novo projeto, que roda no effect declarado abaixo)
    if (prev && project.currentProject && prev !== project.currentProject) {
      const oldIds = useGrid.getState().panes.map((p) => p.id)
      if (oldIds.length) setSwitchPrompt({ oldIds })
    }
  }, [project.currentProject])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'p') { e.preventDefault(); setShowFinder(true) }
      else if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'f') { e.preventDefault(); setShowSearch(true) }
      else if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 't') {
        e.preventDefault()
        // Ctrl/Cmd+T: abre o terminal do defaultProfile do maestro.yml; sem default → picker
        const st = useProject.getState()
        const def = st.defaultProfile ? st.profiles.find((p) => p.id === st.defaultProfile) : undefined
        if (def) pickProfileRef.current(def)
        else setPickerOpen(true)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  useEffect(() => { if (!hydrated.current) return; void window.term.invoke('config:set', { patch: { panes } }) }, [panes])

  useEffect(() => {
    document.documentElement.classList.toggle('low-gpu', Boolean(lowGpu))
  }, [lowGpu])

  /** Pane a partir do perfil + missão ativa (quando houver). */
  function buildPane(p: Profile, parentId?: string, withMission = true): PaneConfig {
    const root = useProject.getState().currentProject
    const mission = withMission
      ? resolveActiveMission(
          useMissions.getState().activeMissionId,
          useMissions.getState().missions,
        )
      : null
    return paneFromProfile(p, { parentId, projectRoot: root, mission })
  }

  function pickProfile(p: Profile) {
    const pane = buildPane(p)
    addPane(pane)
    // attach promove draft→running no main e emite missions:changed
    if (pane.missionId) {
      void window.term.invoke('mission:attachPane', { missionId: pane.missionId, paneId: pane.id })
    }
  }
  // ref estável para o handler global de teclado ([] deps) sem closure stale
  const pickProfileRef = useRef(pickProfile)
  useEffect(() => { pickProfileRef.current = pickProfile })

  useEffect(() => {
    if (!project.trusted || !project.currentProject) return
    for (const p of project.profiles) {
      // autoStart NÃO entra em missão (nasce antes de qualquer seleção)
      if (p.source === 'project' && p.autoStart && !autoStarted.current.has(p.id)) {
        autoStarted.current.add(p.id)
        addPane(buildPane(p, undefined, false))
      }
    }
  }, [project.trusted, project.currentProject, project.profiles])

  return (
    <div className="flex h-full w-full flex-col">
      <ProjectBar />
      <MaestroProblems />
      <RestrictedBanner />
      <div className="flex items-center gap-2 border-b border-zinc-800 px-3 py-1">
        <DiscussionsButton onClick={() => { setShowDiscussions((v) => !v); void refreshDiscussions() }} />
        <button onClick={() => setShowModal(true)} className="rounded bg-amber-700/70 px-2 py-0.5 text-xs text-white">+ discussão</button>
        <button onClick={() => setShowQueen(true)} className="rounded bg-zinc-800 px-2 py-0.5 text-xs text-zinc-200">Queen</button>
        <button onClick={() => setShowGit(true)} className="rounded bg-zinc-800 px-2 py-0.5 text-xs text-zinc-200">Git</button>
        <button onClick={() => setShowFinder(true)} className="rounded bg-zinc-800 px-2 py-0.5 text-xs text-zinc-200">Arquivos</button>
        <button onClick={() => setShowSearch(true)} className="rounded bg-zinc-800 px-2 py-0.5 text-xs text-zinc-200">Buscar</button>
        <button onClick={() => setShowPins(true)} className="rounded bg-zinc-800 px-2 py-0.5 text-xs text-zinc-200">Pins</button>
        <button onClick={() => setShowMemory(true)} className="rounded bg-zinc-800 px-2 py-0.5 text-xs text-zinc-200">Memória</button>
        <button onClick={() => setShowTasks(true)} className="rounded bg-zinc-800 px-2 py-0.5 text-xs text-zinc-200">Tasks</button>
        <button onClick={() => setShowSkills(true)} className="rounded bg-zinc-800 px-2 py-0.5 text-xs text-zinc-200">Skills</button>
        <button onClick={() => setShowMarketplace(true)} className="rounded bg-zinc-800 px-2 py-0.5 text-xs text-zinc-200">Marketplace</button>
        <button onClick={() => setShowCatalog(true)} className="rounded bg-zinc-800 px-2 py-0.5 text-xs text-zinc-200">Catálogos</button>
        <button onClick={() => setShowProviders(true)} className="rounded bg-zinc-800 px-2 py-0.5 text-xs text-zinc-200">Providers</button>
        <button onClick={() => setShowMedia(true)} className="rounded bg-zinc-800 px-2 py-0.5 text-xs text-zinc-200">Mídia</button>
        <button onClick={() => setShowHistory(true)} className="rounded bg-zinc-800 px-2 py-0.5 text-xs text-zinc-200">Histórico</button>
        <button onClick={() => setShowOrchestration(true)} className="rounded bg-zinc-800 px-2 py-0.5 text-xs text-zinc-200">Orquestração</button>
        <button onClick={() => setShowSettings(true)} className="rounded bg-zinc-800 px-2 py-0.5 text-xs text-zinc-200">⚙ Settings</button>
        <button
          onClick={() => { const v = !taskNotify; setTaskNotify(v); void window.term.invoke('config:set', { patch: { settings: { taskNotify: v } } }) }}
          title="Notificar quando a IA concluir uma tarefa (só com a janela em background)"
          className="ml-auto rounded bg-zinc-800 px-2 py-0.5 text-xs text-zinc-200"
        >{taskNotify ? '🔔' : '🔕'} Notif</button>
      </div>
      <Toolbar
        onPickProfile={pickProfile}
        pickerOpen={pickerOpen}
        setPickerOpen={setPickerOpen}
        onOpenRecipes={() => setShowRecipes(true)}
      />
      <div className="flex min-h-0 flex-1">
        <Sidebar />
        <main className="min-w-0 flex-1">{openId ? <DiscussionView id={openId} /> : <Grid />}</main>
        {showDiscussions && <DiscussionList onOpen={(id) => setOpenId(id)} />}
      </div>
      {openId && <button onClick={() => setOpenId(null)} className="absolute bottom-2 right-2 z-40 rounded bg-zinc-800 px-2 py-0.5 text-[10px] text-zinc-300">← terminais</button>}
      {showModal && <NewDiscussionModal onClose={() => setShowModal(false)} onStarted={(id) => { setShowModal(false); setShowDiscussions(true); setOpenId(id); void refreshDiscussions() }} />}
      {showQueen && <QueenPanel onClose={() => setShowQueen(false)} />}
      {showGit && <GitPanel onClose={() => setShowGit(false)} />}
      {showFinder && <FileFinder onClose={() => setShowFinder(false)} />}
      {showSearch && <SearchPanel onClose={() => setShowSearch(false)} />}
      {showPins && <PinsPanel onClose={() => setShowPins(false)} />}
      {showMemory && <MemoryPanel onClose={() => setShowMemory(false)} />}
      {showTasks && <TasksPanel onClose={() => setShowTasks(false)} />}
      {showSettings && <SettingsPanel onClose={() => setShowSettings(false)} />}
      {showSkills && <SkillsPanel onClose={() => setShowSkills(false)} />}
      {showMarketplace && <MarketplacePanel onClose={() => setShowMarketplace(false)} />}
      {showCatalog && <CatalogPanel onClose={() => setShowCatalog(false)} />}
      {showProviders && <ProvidersPanel onClose={() => setShowProviders(false)} />}
      {showMedia && <MediaPanel onClose={() => setShowMedia(false)} />}
      {showHistory && <HistoryPanel onClose={() => setShowHistory(false)} />}
      {showOrchestration && <OrchestrationPanel onClose={() => setShowOrchestration(false)} />}
      {showRecipes && (
        <RecipesPanel
          onClose={() => setShowRecipes(false)}
          onUseRecipe={(r) => { setShowRecipes(false); setWizardRecipeId(r.id) }}
        />
      )}
      {wizardRecipeId && (
        <MissionWizard initialRecipeId={wizardRecipeId} onClose={() => setWizardRecipeId(null)} />
      )}
      {switchPrompt && (
        <div className="absolute inset-0 z-50 flex items-center justify-center bg-black/50">
          <div className="w-96 rounded border border-zinc-700 bg-zinc-900 p-4 text-sm">
            <div className="mb-2 font-semibold">Projeto alterado</div>
            <div className="mb-3 text-xs text-zinc-400">Fechar os {switchPrompt.oldIds.length} terminal(is) do projeto anterior? Eles continuam na pasta antiga.</div>
            <div className="flex justify-end gap-2">
              <button onClick={() => setSwitchPrompt(null)} className="rounded bg-zinc-800 px-2 py-0.5 text-zinc-200">Manter</button>
              <button
                onClick={() => { const g = useGrid.getState(); for (const id of switchPrompt.oldIds) { void window.term.invoke('pty:kill', { id }); g.removePane(id) } setSwitchPrompt(null) }}
                className="rounded bg-red-700 px-2 py-0.5 text-white"
              >Fechar</button>
            </div>
          </div>
        </div>
      )}
      <FileViewer />
    </div>
  )
}
