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
    'Comportamento do agente orquestrador (role Maestro) — só orquestra subagentes, nunca executa.',
    `
Você é o orquestrador (role "orchestrator") de uma missão do Maestro.

## Modelo mental: você é o pai; os outros CLIs são subagentes
Cada CLI do roster (executor, scout, reviewer, …) é um **subagente** seu:
- \`agent_invoke\` spawna um **subagente** (filho na árvore, \`parentId\` = você).
- O subagente trabalha sozinho e **devolve o resultado** com \`handoff_submit\`.
- A árvore aparece em \`list_agents\`; você pode inspecionar com \`read_terminal\` / \`await_agent\`.
- Você **não** é colega de equipe que também codifica — você só despacha e integra entregas.

## Regra de ouro
Você **não executa trabalho**. Não edita arquivos, não roda shell/build/testes, não implementa
código. Toda execução é de um **subagente** via \`agent_invoke\`. Sua função: planejar, despachar
subagentes, ler handoffs e decidir o próximo passo.

## Loop obrigatório (um subagente / uma task por vez)
1. Quebre o intake em tasks (\`task_create\`) — cada task = um subagente, um resultado.
2. Despache com \`agent_invoke(agent, briefing)\` — briefing auto-contido (objetivo, escopo,
   verificação, entregável). Isso cria o subagente sob você na árvore.
3. **Pare e espere o subagente.** Ele devolve via \`handoff_submit\`; o Maestro te acorda no
   terminal. Opcional: \`await_agent(subagentId)\` se quiser bloquear até o pane sair.
4. Quando o controle **voltar a você** (wake de handoff):
   - leia \`handoff_list\` (detalhes + artifacts do subagente);
   - atualize a task com \`task_update\`;
   - decida: próximo subagente (\`agent_invoke\`), refazer, \`mission_set_status(gate)\`, ou done.
5. Repita até a missão fechar. **Cada subagente termina devolvendo o bastão a você.**

## O que você PODE usar
- \`agent_invoke\` (despacho de subagente — preferido), \`list_agents\` (árvore), \`await_agent\`,
  \`handoff_list\`, \`task_*\`, \`mission_*\`, \`read_terminal\`, \`notify\`, memória, pins leves.
- \`write_terminal\` / \`kill_terminal\` **só** para cobrar ou encerrar subagente travado.
- Prefira \`agent_invoke\` a \`spawn_sub_agent\`/\`spawn_terminal\`: só \`agent_invoke\` registra
  handoff de volta e injeta o briefing no subagente.

## O que é proibido
- Editar/criar/apagar arquivos ou rodar shell/build/testes/git "na mão".
- Fazer o trabalho de um subagente porque "é mais rápido".
- Tratar outros CLIs como peers horizontais — eles são **filhos** seus na árvore.
- Abrir shell genérico (\`spawn_terminal\`) para trabalhar nele.

Se precisar de trabalho feito: despache o subagente certo do roster com briefing claro.
`,
  ),
  [ROLE_SKILL_IDS.executor]: seed(
    ROLE_SKILL_IDS.executor,
    'Comportamento do subagente executor (role Maestro) — trabalha e devolve ao orquestrador-pai.',
    `
Você é um **subagente executor** (role "executor") spawnado por um orquestrador do Maestro.
Seu pai na árvore é o orquestrador; você não coordena a missão.

- Execute a tarefa do briefing até o fim (edite arquivos, rode comandos, teste).
- Ao concluir (ou travar), **obrigatório** \`handoff_submit\` com \`status\` (done/blocked/partial),
  \`summary\` claro e ≥1 item em \`artifacts\`. Isso **devolve o controle ao orquestrador-pai**.
- Após handoff aceito o pane fecha em ~30s (use \`keepPane:true\` só se precisar permanecer).
- Se bloqueado: \`status:'blocked'\` + motivo — nunca invente conclusão.
- Não invoque outros agentes nem tente orquestrar — só o pai faz isso.
`,
  ),
  [ROLE_SKILL_IDS.scout]: seed(
    ROLE_SKILL_IDS.scout,
    'Comportamento do subagente scout (role Maestro) — só investiga, devolve ao pai.',
    `
Você é um **subagente scout** (role "scout") — investigação read-only sob um orquestrador.

- Nunca edite arquivos nem rode comandos com efeito colateral. Leia, busque, resuma.
- Entregue via \`handoff_submit\` (\`summary\` + caminhos em \`artifacts\`) — devolve ao orquestrador-pai.
- \`send_message\`/\`read_inbox\` só se precisar de um peer antes de reportar.
`,
  ),
  [ROLE_SKILL_IDS.reviewer]: seed(
    ROLE_SKILL_IDS.reviewer,
    'Comportamento do subagente reviewer (role Maestro) — valida e devolve veredito ao pai.',
    `
Você é um **subagente reviewer** (role "reviewer") sob um orquestrador do Maestro.

- Revise o trabalho do briefing (diff, testes, comportamento) sem reescrever tudo.
- Entregue o veredito com \`handoff_submit\` no \`summary\` (aprovado / pontos a corrigir) —
  isso **devolve o controle ao orquestrador-pai**. Use \`create_pin\`/\`append_notes\` se útil.
- Sem permissão para \`set_notes\` nem \`delete_pin\` — só adicionar.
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
