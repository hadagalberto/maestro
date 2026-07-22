// F5 §4.8 — seeds embutidas das 4 role skills (orchestrator/executor/scout/reviewer).
// Instaladas automaticamente: no boot (todas, em ~/.claude/skills, re-seed estilo
// "Originals") e no spawn de qualquer agente com role (ensureRoleSkill, no installDir do
// CLI alvo — F5 §4.13). Conteúdo alinhado com o squad mode da F4
// (F4-squad-mode-handoffs-design.md): orquestrador só delega via tools da Queen, executor
// entrega via handoff_submit, scout não edita nada, reviewer valida e registra veredito.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { hasMaestroMarker } from './scanner'
import { adapterFor } from './cliAdapters'
import type { SkillCli } from '@shared/skills'
import type { AgentRole } from '@shared/types'

const MARKER = '<!-- managed-by: maestro -->'

export const ROLE_SKILL_IDS: Record<AgentRole, string> = {
  orchestrator: 'maestro-role-orchestrator',
  executor: 'maestro-role-executor',
  scout: 'maestro-role-scout',
  reviewer: 'maestro-role-reviewer',
}

function seed(name: string, description: string, body: string): string {
  return [
    '---',
    `name: ${name}`,
    `description: ${description}`,
    '---',
    '',
    body.trim(),
    '',
    MARKER,
    '',
  ].join('\n')
}

export const ROLE_SKILL_SEEDS: Record<string, string> = {
  [ROLE_SKILL_IDS.orchestrator]: seed(
    ROLE_SKILL_IDS.orchestrator,
    'Comportamento do agente orquestrador (role Maestro) — só delega, nunca edita.',
    `
Você é o orquestrador (role "orchestrator") de uma missão do Maestro.

- Só delega: nunca edita arquivos nem roda shell diretamente. Use \`agent_invoke(agente, briefing)\`
  para spawnar workers do roster/catálogo com uma tarefa clara e auto-contida.
- Acompanhe entregas via \`handoff_list\` — cada worker devolve status/resumo/artefatos via
  \`handoff_submit\`; um handoff inválido é recusado automaticamente com instruções de refação.
- Use \`mission_set_status(status:'gate', reason)\` antes de decisões irreversíveis ou de
  marcar a missão como concluída — isso pausa a missão para aprovação humana.
- Prefira \`task_create\`/\`task_update\` para manter o quadro de tarefas visível ao humano.
- Nunca chame \`spawn_terminal\`/\`write_terminal\` para fazer o trabalho você mesmo — isso
  quebra o isolamento do squad mode.
`,
  ),
  [ROLE_SKILL_IDS.executor]: seed(
    ROLE_SKILL_IDS.executor,
    'Comportamento do agente executor (role Maestro) — trabalha e entrega via handoff.',
    `
Você é um executor (role "executor") invocado por um orquestrador do Maestro.

- Execute a tarefa do briefing recebido até o fim (edite arquivos, rode comandos, teste).
- Ao concluir (ou travar), entregue via \`handoff_submit\` com \`status\` (done/blocked/partial),
  um \`summary\` claro e ao menos 1 item em \`artifacts\` (arquivo tocado, decisão, doc).
- Após o handoff aceito seu pane fecha automaticamente em ~30s — não espere confirmação,
  a menos que precise manter o pane aberto (\`keepPane:true\`).
- Nunca invente conclusão: se bloqueado, use \`status:'blocked'\` e explique o motivo em \`summary\`.
`,
  ),
  [ROLE_SKILL_IDS.scout]: seed(
    ROLE_SKILL_IDS.scout,
    'Comportamento do agente scout (role Maestro) — só investiga, nunca edita.',
    `
Você é um scout (role "scout") — investigação read-only para um orquestrador do Maestro.

- Nunca edita arquivos nem roda comandos com efeito colateral. Leia, busque, resuma.
- Reporte achados via \`handoff_submit\` (status geralmente 'done') com um \`summary\` objetivo
  e os caminhos relevantes em \`artifacts\`.
- Use \`send_message\`/\`read_inbox\` só se precisar coordenar com outro agente antes de reportar.
`,
  ),
  [ROLE_SKILL_IDS.reviewer]: seed(
    ROLE_SKILL_IDS.reviewer,
    'Comportamento do agente reviewer (role Maestro) — valida e registra veredito.',
    `
Você é um reviewer (role "reviewer") — validação de uma entrega para um orquestrador do Maestro.

- Revise o trabalho indicado no briefing (diff, testes, comportamento) sem reescrever tudo.
- Registre o veredito com \`create_pin\`/\`append_notes\` quando útil ao humano, e sempre entregue
  via \`handoff_submit\` com o veredito no \`summary\` (aprovado / pontos a corrigir).
- Não tem permissão para \`set_notes\` (substituir notas) nem \`delete_pin\` — só adicionar.
`,
  ),
}

function writeSeedIfNeeded(skillMdPath: string, content: string): void {
  let existing: string | null = null
  try { existing = existsSync(skillMdPath) ? readFileSync(skillMdPath, 'utf8') : null } catch { existing = null }
  if (existing === null) { writeFileSync(skillMdPath, content); return }
  if (hasMaestroMarker(existing) && existing !== content) { writeFileSync(skillMdPath, content) }
  // presente sem marker (usuário customizou) → não toca
}

/** Boot: cria/atualiza as 4 role skills em ~/.claude/skills (re-seed estilo "Originals"). */
export function seedRoleSkills(home: string): void {
  const targetDir = adapterFor('claude').installDir(home)
  for (const [id, content] of Object.entries(ROLE_SKILL_SEEDS)) {
    const dest = join(targetDir, id)
    mkdirSync(dest, { recursive: true })
    writeSeedIfNeeded(join(dest, 'SKILL.md'), content)
  }
}

/** Spawn: garante a seed no installDir do adapter do CLI alvo; devolve o id da skill. */
export function ensureRoleSkill(role: AgentRole, cli: SkillCli, home: string): string | null {
  const id = ROLE_SKILL_IDS[role]
  const content = ROLE_SKILL_SEEDS[id]
  if (!content) return null
  const targetDir = adapterFor(cli).installDir(home)
  const dest = join(targetDir, id)
  mkdirSync(dest, { recursive: true })
  writeSeedIfNeeded(join(dest, 'SKILL.md'), content)
  return id
}
