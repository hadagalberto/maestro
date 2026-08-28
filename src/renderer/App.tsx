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
import { GitPanel } from './ui/GitPanel'
import { FileFinder } from './ui/FileFinder'
import { SearchPanel } from './ui/SearchPanel'
import { FileViewer } from './ui/FileViewer'
import { OrchestrationPanel } from './ui/OrchestrationPanel'
import { MissionWizard } from './ui/MissionWizard'
import { SettingsCockpit, type CockpitSection } from './ui/SettingsCockpit'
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
  const [showGit, setShowGit] = useState(false)
  const [showFinder, setShowFinder] = useState(false)
  const [showSearch, setShowSearch] = useState(false)
  const [showOrchestration, setShowOrchestration] = useState(false)
  // F8 (Cockpit de Configurações) — substitui os 12 painéis/botões da fileira principal
  // (Geral/Providers/Mídia/Harness/Agentes/Skills/Marketplace/Receitas/Catálogos/
  // Histórico/Tasks/Pins/Memória/Discussões/Queen) por um único full-screen com sidebar.
  const [showCockpit, setShowCockpit] = useState(false)
  const [cockpitSection, setCockpitSection] = useState<CockpitSection | undefined>(undefined)
  function openCockpit(section?: CockpitSection) {
    setCockpitSection(section)
    setShowCockpit(true)
  }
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
      else if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key === ',') { e.preventDefault(); openCockpit() }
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
    <div className="m-shell flex h-full w-full flex-col">
      {/* Barra única de cockpit: marca + projeto + ferramentas + agentes */}
      <header className="m-topbar">
        <div className="m-brand" title="Maestro">
          <span className="m-brand-mark" aria-hidden />
          <span className="m-brand-name">Mae<span>stro</span></span>
        </div>
        <span className="m-sep" aria-hidden />
        <ProjectBar />
        <span className="m-sep" aria-hidden />
        <DiscussionsButton onClick={() => { setShowDiscussions((v) => !v); void refreshDiscussions() }} />
        <button type="button" onClick={() => setShowModal(true)} className="m-btn m-btn-primary">+ discussão</button>
        <button type="button" onClick={() => setShowGit(true)} className="m-btn">Git</button>
        <button type="button" onClick={() => setShowFinder(true)} className="m-btn">Arquivos</button>
        <button type="button" onClick={() => setShowOrchestration(true)} className="m-btn">Orquestração</button>
        <button type="button" onClick={() => openCockpit()} className="m-btn" title="Configurações (Ctrl+,)">Config</button>
        <div className="ml-auto flex items-center gap-1.5">
          <Toolbar
            onPickProfile={pickProfile}
            pickerOpen={pickerOpen}
            setPickerOpen={setPickerOpen}
            onOpenRecipes={() => openCockpit('receitas')}
            compact
          />
          <button
            type="button"
            onClick={() => { const v = !taskNotify; setTaskNotify(v); void window.term.invoke('config:set', { patch: { settings: { taskNotify: v } } }) }}
            title="Notificar quando a IA concluir uma tarefa (só com a janela em background)"
            className="m-btn m-btn-ghost"
          >{taskNotify ? 'Notif on' : 'Notif off'}</button>
        </div>
      </header>
      <MaestroProblems />
      <RestrictedBanner />
      <div className="flex min-h-0 flex-1">
        <Sidebar />
        <main className="min-w-0 flex-1 bg-[var(--m-bg)]">{openId ? <DiscussionView id={openId} /> : <Grid />}</main>
        {showDiscussions && <DiscussionList onOpen={(id) => setOpenId(id)} />}
      </div>
      {openId && (
        <button type="button" onClick={() => setOpenId(null)} className="m-btn absolute bottom-3 right-3 z-40 shadow-lg">
          ← terminais
        </button>
      )}
      {showModal && <NewDiscussionModal onClose={() => setShowModal(false)} onStarted={(id) => { setShowModal(false); setShowDiscussions(true); setOpenId(id); void refreshDiscussions() }} />}
      {showGit && <GitPanel onClose={() => setShowGit(false)} />}
      {showFinder && <FileFinder onClose={() => setShowFinder(false)} />}
      {showSearch && <SearchPanel onClose={() => setShowSearch(false)} />}
      {showOrchestration && <OrchestrationPanel onClose={() => setShowOrchestration(false)} />}
      {showCockpit && (
        <SettingsCockpit
          initialSection={cockpitSection}
          onClose={() => setShowCockpit(false)}
          onUseRecipe={(r) => { setShowCockpit(false); setWizardRecipeId(r.id) }}
          onOpenDiscussion={(id) => { setShowCockpit(false); setShowDiscussions(true); setOpenId(id) }}
        />
      )}
      {wizardRecipeId && (
        <MissionWizard initialRecipeId={wizardRecipeId} onClose={() => setWizardRecipeId(null)} />
      )}
      {switchPrompt && (
        <div className="m-modal-backdrop">
          <div className="m-modal w-96 p-4 text-sm">
            <div className="mb-2 font-semibold text-[var(--m-text)]">Projeto alterado</div>
            <div className="mb-3 text-xs text-[var(--m-text-dim)]">Fechar os {switchPrompt.oldIds.length} terminal(is) do projeto anterior? Eles continuam na pasta antiga.</div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setSwitchPrompt(null)} className="m-btn">Manter</button>
              <button
                type="button"
                onClick={() => { const g = useGrid.getState(); for (const id of switchPrompt.oldIds) { void window.term.invoke('pty:kill', { id }); g.removePane(id) } setSwitchPrompt(null) }}
                className="m-btn m-btn-danger"
              >Fechar</button>
            </div>
          </div>
        </div>
      )}
      <FileViewer />
    </div>
  )
}
