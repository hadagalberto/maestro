// F5 §4.7 — conteúdo do hook PreToolUse do claude como constante TS (evita mexer no
// empacotamento do electron-builder: o arquivo é escrito em runtime por ensureEnforcerFiles).
// Script CJS standalone (sem deps): lê stdin JSON {tool_name, tool_input:{skill}}.
// env MAESTRO_ALLOWED_SKILLS ausente ou '*' → allow (exit 0, sem stdout).
// CSV → skill ∈ lista → allow; senão → stdout com permissionDecision:'deny' (exit 0 —
// o claude trata exit != 0/2 como erro não-bloqueante; por isso SEMPRE saímos com 0 e
// deixamos a decisão no JSON, ver apêndice "hook fail-open" da spec).
export const SKILL_GATE_CJS = `#!/usr/bin/env node
// Gerado pelo Maestro — não editar (sobrescrito no boot). skill-gate.cjs (F5).
'use strict';
let raw = '';
process.stdin.on('data', (chunk) => { raw += chunk; });
process.stdin.on('end', () => {
  let skill = null;
  try {
    const input = JSON.parse(raw || '{}');
    skill = input && input.tool_input && input.tool_input.skill;
  } catch (e) { /* stdin inválido — fail-open (allow) */ }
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
