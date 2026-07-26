// F8 (Cockpit de Configurações) — consolida os 18 painéis/16 botões da fileira principal
// num único full-screen com sidebar (molde do Overclock). Cada painel migrado ganhou uma
// prop `embedded` (ver SettingsPanel/ProvidersPanel/etc.) que remove o próprio shell
// (fixed/absolute inset-0 + backdrop + botão fechar) e passa a ocupar 100% do container —
// aqui. Sem prop embedded, os painéis continuam idênticos a antes (usados só por Git/
// Arquivos/Orquestração, que NÃO entram no cockpit — ver decisão do dono do produto).
//
// "Harness automático" (SETUP) é, hoje, um bloco dentro do próprio SettingsPanel (H6) — não
// foi extraído para um componente próprio porque SettingsPanel.browser.test.tsx depende do
// harness ser salvo junto com o resto das configs num único clique em "salvar" (um único
// patch combinado). Extrair quebraria esse contrato de teste ou exigiria duplicar a lógica
// de persistência. Por isso o item "Harness automático" da sidebar aponta pro mesmo
// conteúdo de "Geral" (SettingsPanel embedded) — o usuário rola até a seção Harness lá
// dentro. Ver retorno da tarefa F8/cockpit para o registro dessa limitação.

import { useState } from 'react'
import type { Recipe } from '@shared/recipes'
import { SettingsPanel } from './SettingsPanel'
import { ProvidersPanel } from './ProvidersPanel'
import { MediaPanel } from './MediaPanel'
import { AgentCatalog } from './AgentCatalog'
import { SkillsPanel } from './SkillsPanel'
import { MarketplacePanel } from './MarketplacePanel'
import { RecipesPanel } from './RecipesPanel'
import { CatalogPanel } from './CatalogPanel'
import { HistoryPanel } from './HistoryPanel'
import { TasksPanel } from './TasksPanel'
import { PinsPanel } from './PinsPanel'
import { MemoryPanel } from './MemoryPanel'
import { DiscussionList } from './DiscussionList'
import { QueenPanel } from './QueenPanel'

export type CockpitSection =
  | 'geral' | 'providers' | 'media' | 'harness'
  | 'agentes' | 'skills' | 'marketplace' | 'receitas' | 'catalogos'
  | 'historico' | 'tasks' | 'pins' | 'memoria' | 'discussoes'
  | 'queen'

interface CockpitItem { id: CockpitSection; label: string }
interface CockpitGroup { label: string; items: CockpitItem[] }

const GROUPS: CockpitGroup[] = [
  {
    label: 'Setup',
    items: [
      { id: 'geral', label: 'Geral' },
      { id: 'providers', label: 'Providers' },
      { id: 'media', label: 'Mídia' },
      { id: 'harness', label: 'Harness automático' },
    ],
  },
  {
    label: 'Catálogo',
    items: [
      { id: 'agentes', label: 'Agentes' },
      { id: 'skills', label: 'Skills' },
      { id: 'marketplace', label: 'Marketplace' },
      { id: 'receitas', label: 'Receitas' },
      { id: 'catalogos', label: 'Catálogos' },
    ],
  },
  {
    label: 'Dados',
    items: [
      { id: 'historico', label: 'Histórico' },
      { id: 'tasks', label: 'Tasks' },
      { id: 'pins', label: 'Pins' },
      { id: 'memoria', label: 'Memória' },
      { id: 'discussoes', label: 'Discussões' },
    ],
  },
  {
    label: 'Avançado',
    items: [
      { id: 'queen', label: 'Queen' },
    ],
  },
]

const noop = () => {}

export function SettingsCockpit({
  onClose,
  initialSection,
  onUseRecipe,
  onOpenDiscussion,
}: {
  onClose: () => void
  initialSection?: CockpitSection
  onUseRecipe?: (recipe: Recipe) => void
  onOpenDiscussion?: (id: string) => void
}) {
  const [section, setSection] = useState<CockpitSection>(initialSection ?? 'geral')

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-zinc-950 text-sm" data-testid="settings-cockpit">
      <div className="flex items-center gap-2 border-b border-zinc-800 px-4 py-2">
        <span className="text-sm font-semibold text-zinc-100">Configurações</span>
        <button
          type="button"
          onClick={onClose}
          data-testid="cockpit-close"
          aria-label="fechar configurações"
          className="ml-auto rounded px-2 py-0.5 text-lg leading-none text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
        >
          ×
        </button>
      </div>
      <div className="flex min-h-0 flex-1">
        <nav className="w-56 shrink-0 overflow-y-auto border-r border-zinc-800 py-2" data-testid="cockpit-sidebar">
          {GROUPS.map((g) => (
            <div key={g.label} className="mb-3">
              <div className="px-3 pb-1 text-[10px] font-medium uppercase tracking-wide text-zinc-600">
                {g.label}
              </div>
              {g.items.map((it) => (
                <button
                  key={it.id}
                  type="button"
                  data-testid={`cockpit-nav-${it.id}`}
                  onClick={() => setSection(it.id)}
                  className={`flex w-full items-center px-3 py-1.5 text-left text-xs ${
                    section === it.id
                      ? 'bg-sky-900/40 text-sky-300'
                      : 'text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200'
                  }`}
                >
                  {it.label}
                </button>
              ))}
            </div>
          ))}
        </nav>
        <div className="min-h-0 flex-1 overflow-y-auto" data-testid="cockpit-content">
          {/* SettingsPanel monta 2x (geral/harness) — barato, mesmo padrão de re-montagem
              usado ao trocar de seção nos demais itens (cada troca desmonta o anterior). */}
          {(section === 'geral' || section === 'harness') && <SettingsPanel embedded onClose={noop} />}
          {section === 'providers' && <ProvidersPanel embedded onClose={noop} />}
          {section === 'media' && <MediaPanel embedded onClose={noop} />}
          {section === 'agentes' && <AgentCatalog embedded onClose={noop} />}
          {section === 'skills' && <SkillsPanel embedded onClose={noop} />}
          {section === 'marketplace' && <MarketplacePanel embedded onClose={noop} />}
          {section === 'receitas' && <RecipesPanel embedded onClose={noop} onUseRecipe={onUseRecipe} />}
          {section === 'catalogos' && <CatalogPanel embedded onClose={noop} />}
          {section === 'historico' && <HistoryPanel embedded onClose={noop} />}
          {section === 'tasks' && <TasksPanel embedded onClose={noop} />}
          {section === 'pins' && <PinsPanel embedded onClose={noop} />}
          {section === 'memoria' && <MemoryPanel embedded onClose={noop} />}
          {section === 'discussoes' && (
            <DiscussionList embedded onOpen={(id) => onOpenDiscussion?.(id)} />
          )}
          {section === 'queen' && <QueenPanel embedded onClose={noop} />}
        </div>
      </div>
    </div>
  )
}
