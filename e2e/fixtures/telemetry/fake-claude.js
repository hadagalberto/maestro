// Fixture do e2e/telemetry.spec.ts (F7 §7) — simula um "claude" real gravando JSONL de
// sessão em disco enquanto imprime algo no PTY (necessário pra correlação do
// SessionMatcher: precisa de output do pane + crescimento do arquivo no mesmo poll).
// Mesma regra de slug de src/main/telemetry/slug.ts (duplicada aqui de propósito — este
// script roda isolado, fora do bundle do app).
const fs = require('fs')
const path = require('path')

const root = process.env.MAESTRO_TELEMETRY_CLAUDE_ROOT
if (!root) { process.stderr.write('MAESTRO_TELEMETRY_CLAUDE_ROOT não definido\n'); process.exit(1) }

const slug = path.resolve(process.cwd()).replace(/[^a-zA-Z0-9]/g, '-')
const dir = path.join(root, slug)
fs.mkdirSync(dir, { recursive: true })
const file = path.join(dir, 'fake-session.jsonl')

let i = 0
const TICKS = 14
const timer = setInterval(() => {
  i++
  const line = JSON.stringify({
    type: 'assistant',
    message: { id: `msg_${i}`, model: 'claude-sonnet-5', usage: { input_tokens: 100, output_tokens: 20 } },
  })
  fs.appendFileSync(file, line + '\n')
  process.stdout.write(`tick ${i}\n`)
  if (i >= TICKS) clearInterval(timer)
}, 1000)
