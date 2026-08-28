// F5 §4.7 — conteúdo do hook PreToolUse do claude como constante TS (evita mexer no
// empacotamento do electron-builder: o arquivo é escrito em runtime por ensureEnforcerFiles).
// Script CJS standalone (sem deps): lê stdin JSON {tool_name, tool_input:{skill}}.
//
// Ordem de decisão:
// 1) MAESTRO_ROLE=orchestrator + tool de execução (Bash/Edit/Write/…) → deny
//    (orquestrador só orquestra; workers executam e devolvem via handoff).
// 2) tool_name === 'Skill' + allowlist: env MAESTRO_ALLOWED_SKILLS ausente ou '*' → allow;
//    CSV → skill ∈ lista → allow; senão deny.
// 3) demais tools → allow.
//
// Sempre exit 0: o claude trata exit != 0/2 como erro não-bloqueante; a decisão vai no JSON
// (apêndice "hook fail-open" da spec).
export const SKILL_GATE_CJS = `#!/usr/bin/env node
// Gerado pelo Maestro — não editar (sobrescrito no boot). skill-gate.cjs (F5 + pure-orch).
'use strict';
let raw = '';
process.stdin.on('data', (chunk) => { raw += chunk; });
process.stdin.on('end', () => {
  let skill = null;
  let toolName = '';
  try {
    const input = JSON.parse(raw || '{}');
    toolName = (input && input.tool_name) ? String(input.tool_name) : '';
    skill = input && input.tool_input && input.tool_input.skill;
  } catch (e) { /* stdin inválido — fail-open (allow) */ }

  // Pure-orch: orquestrador não executa (shell / mutação de arquivo).
  const role = process.env.MAESTRO_ROLE || '';
  if (role === 'orchestrator') {
    const denyExec = /^(Bash|Edit|Write|MultiEdit|NotebookEdit)$/i;
    if (denyExec.test(toolName)) {
      process.stdout.write(JSON.stringify({
        hookSpecificOutput: {
          hookEventName: 'PreToolUse',
          permissionDecision: 'deny',
          permissionDecisionReason: 'orquestrador Maestro só orquestra — delegue via agent_invoke e espere o handoff (sem Bash/Edit/Write)',
        },
      }));
      process.exit(0);
    }
  }

  // Allowlist de skills (só aplica a tool Skill).
  if (toolName && toolName !== 'Skill') { process.exit(0); }
  const allowedEnv = process.env.MAESTRO_ALLOWED_SKILLS;
  if (!allowedEnv || allowedEnv === '*') { process.exit(0); }
  const allowed = allowedEnv.split(',').map((s) => s.trim()).filter(Boolean);
  if (skill != null && allowed.indexOf(skill) !== -1) { process.exit(0); }
  process.stdout.write(JSON.stringify({
    hookSpecificOutput: {
      hookEventName: 'PreToolUse',
      permissionDecision: 'deny',
      permissionDecisionReason: 'skill fora da allowlist do Maestro',
    },
  }));
  process.exit(0);
});
`
