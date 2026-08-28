import type { AgentRole } from '@shared/types'

/** Rótulo curto + cor por role (F3) — identidade do agente visível no header do pane. */
const ROLE_UI: Record<AgentRole, { label: string; fg: string; bg: string }> = {
  orchestrator: { label: 'MAESTRO', fg: '#f5a623', bg: 'rgba(245,166,35,0.16)' },
  executor: { label: 'EXEC', fg: '#3dd68c', bg: 'rgba(61,214,140,0.14)' },
  scout: { label: 'SCOUT', fg: '#6cb6ff', bg: 'rgba(108,182,255,0.14)' },
  reviewer: { label: 'REVIEW', fg: '#c4b5fd', bg: 'rgba(196,181,253,0.14)' },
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
