import type { AgentRole } from '@shared/types'

/** Rótulo curto + cor por role (F3) — identidade do agente visível no header do pane. */
const ROLE_UI: Record<AgentRole, { label: string; fg: string; bg: string }> = {
  orchestrator: { label: 'MAESTRO', fg: '#f0b429', bg: 'rgba(240,180,41,0.14)' },
  executor: { label: 'EXECUTOR', fg: '#3fb950', bg: 'rgba(63,185,80,0.14)' },
  scout: { label: 'SCOUT', fg: '#58a6ff', bg: 'rgba(88,166,255,0.14)' },
  reviewer: { label: 'REVIEWER', fg: '#bc8cff', bg: 'rgba(188,140,255,0.14)' },
}

export const roleLabel = (r: AgentRole): string => ROLE_UI[r].label
export const roleColor = (r: AgentRole): string => ROLE_UI[r].fg

export function RoleBadge({ role }: { role?: AgentRole }) {
  if (!role) return null
  const ui = ROLE_UI[role]
  return (
    <span
      data-testid={`role-badge-${role}`}
      title={`role: ${role}`}
      className="shrink-0 rounded-sm px-1 text-[9px] font-semibold tracking-wide"
      style={{ color: ui.fg, background: ui.bg }}
    >
      {ui.label}
    </span>
  )
}
