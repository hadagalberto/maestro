// F8 (Cockpit de Configurações) — consolida os painéis da fileira principal num único
// full-screen com sidebar. Cada painel migrado ganhou prop `embedded` (SettingsPanel/
// ProvidersPanel/etc.) que remove o próprio shell e ocupa 100% do container. Sem
// embedded, os painéis ficam iguais (Git/Arquivos/Orquestração fora do cockpit).
//
// "Harness por tipo de task" (SETUP) é tela própria (TaskHarnessPanel) com salvar próprio —
// escolhe CLI/modelo/effort de cada tipo de tarefa. Saiu do SettingsPanel para não existirem
// dois editores da mesma chave de settings (harnessOverride/autoHarness/modelTiers).

import { useState } from 'react'
import type { Recipe } from '@shared/recipes'
import { SettingsPanel } from './SettingsPanel'
import { TaskHarnessPanel } from './TaskHarnessPanel'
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
      { id: 'harness', label: 'Harness por task' },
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
    <div className="fixed inset-0 z-50 flex flex-col bg-[var(--m-bg)] text-sm text-[var(--m-text)]" data-testid="settings-cockpit">
      <div className="m-topbar px-4">
        <div className="m-brand">
          <span className="m-brand-mark" aria-hidden />
          <span className="m-brand-name">Cock<span>pit</span></span>
        </div>
        <span className="text-sm font-semibold text-[var(--m-text)]">Configurações</span>
        <button
          type="button"
          onClick={onClose}
          data-testid="cockpit-close"
          aria-label="fechar configurações"
          className="m-btn m-btn-ghost ml-auto text-lg leading-none"
        >
          ×
        </button>
      </div>
      <div className="flex min-h-0 flex-1">
        <nav className="m-rail w-56 overflow-y-auto py-2" data-testid="cockpit-sidebar">
          {GROUPS.map((g) => (
            <div key={g.label} className="mb-3">
              <div className="px-3 pb-1 text-[10px] font-medium uppercase tracking-wider text-[var(--m-text-faint)]">
                {g.label}
              </div>
              {g.items.map((it) => (
                <button
                  key={it.id}
                  type="button"
                  data-testid={`cockpit-nav-${it.id}`}
                  onClick={() => setSection(it.id)}
                  className={`flex w-full items-center border-l-2 px-3 py-1.5 text-left text-xs transition-colors ${
                    section === it.id
                      ? 'border-[var(--m-accent)] bg-[var(--m-accent-soft)] text-[#fcd34d]'
                      : 'border-transparent text-[var(--m-text-dim)] hover:bg-[var(--m-bg-hover)] hover:text-[var(--m-text)]'
                  }`}
                >
                  {it.label}
                </button>
              ))}
            </div>
          ))}
        </nav>
        <div className="min-h-0 flex-1 overflow-y-auto bg-[var(--m-bg)]" data-testid="cockpit-content">
          {section === 'geral' && <SettingsPanel embedded onClose={noop} />}
          {section === 'harness' && <TaskHarnessPanel embedded onClose={noop} />}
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
