export interface QueenInfo { running: boolean; url: string | null; port: number | null; token: string | null; mcpConfigPath: string | null }
export type TerminalOp = 'terminals.list' | 'terminals.spawn' | 'terminals.kill' | 'terminals.read' | 'terminals.write'
export interface QueenRequest { reqId: string; op: TerminalOp; args: Record<string, unknown> }
export interface QueenResponse { reqId: string; ok: boolean; result?: unknown; error?: string }
export interface MailMessage { id: string; from: string; to: string; text: string; ts: number; read: boolean }

/**
 * Token por-pane da Queen (F4 §4.1): `<tokenBase>.<terminalId>`. O UUID do pane não
 * contém `.`; o servidor faz split no primeiro `.` e compara SÓ a base timing-safe.
 * Substitui o `?tid=` client-asserted do F3 — a identidade agora vem do token.
 */
export const paneToken = (base: string, terminalId: string): string => `${base}.${terminalId}`

/** Identidade da sessão MCP derivada do token por-pane (nunca de argumento do cliente). */
export interface QueenCaller { terminalId: string | null }

/** Origem de um handoff — derivada da sessão, nunca do argumento do cliente. */
export interface HandoffFrom { terminalId: string; agentName: string }

/** Custo agregado do handoff — hook F7; nunca preenchido em F4. */
export interface HandoffCost { tokensIn?: number; tokensOut?: number; usd?: number }

/** Entrega estruturada de um worker ao seu orquestrador (F4 §4.4). */
export interface Handoff {
  id: string
  missionId: string | null
  projectRoot: string | null
  from: HandoffFrom
  to: string                                        // terminalId do orquestrador
  status: 'done' | 'blocked' | 'partial'
  summary: string
  artifacts: { path?: string; description: string }[]
  details?: string
  nextSteps?: string[]
  createdAt: number
  acceptedAt: number                                // v1: aceito = passou no schema
  cost?: HandoffCost                                // hook F7 — nunca preenchido em F4
}
