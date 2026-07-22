// F8 §4.2 — receitas da casa (3 squads de referência), como dados (mesma filosofia dos
// templates de discussão em ./discussion/templates.ts). ids estáveis prefixados `builtin-`;
// somente-leitura (RecipesStore/recipe_save recusam save/delete nesses ids).
import type { Recipe } from './recipes'

const CREATED_AT = 1768953600000 // fixo (data do design doc) — builtins não têm histórico real

export const BUILTIN_RECIPES: Recipe[] = [
  {
    id: 'builtin-site-factory',
    name: 'Site Factory',
    description: 'Squad que produz uma landing page do zero: escopo, styleboard, build e QA.',
    mode: 'squad',
    roster: [
      { role: 'orchestrator', profileHint: 'claude', name: 'maestro' },
      { role: 'scout', profileHint: 'claude', name: 'design-scout' },
      { role: 'executor', profileHint: 'claude', name: 'frontend' },
      { role: 'reviewer', profileHint: 'claude', name: 'qa' },
    ],
    intake: [
      { id: 'publico-alvo', label: 'Público-alvo' },
      { id: 'proposta-valor', label: 'Proposta de valor + CTA' },
      { id: 'secoes', label: 'Seções', value: 'hero, features, prova social, CTA final' },
      { id: 'url-conteudo', label: 'URL do conteúdo' },
      { id: 'referencia-visual', label: 'Referência visual' },
      { id: 'dominio', label: 'Domínio', value: 'preview' },
    ],
    gates: [
      { id: 'styleboard', label: 'Aprovar styleboard antes de construir' },
      { id: 'qa-report', label: 'Aprovar relatório de QA antes da entrega' },
    ],
    builtin: true,
    createdAt: CREATED_AT,
    updatedAt: CREATED_AT,
  },
  {
    id: 'builtin-auditoria-seguranca',
    name: 'Auditoria de Segurança',
    description: 'Squad que audita auth/multi-tenant/webhooks contra OWASP API Top 10 e corrige o que achar.',
    mode: 'squad',
    roster: [
      { role: 'orchestrator', profileHint: 'claude', name: 'maestro' },
      { role: 'reviewer', profileHint: 'claude', name: 'auditor-auth' },
      { role: 'reviewer', profileHint: 'claude', name: 'auditor-dados' },
      { role: 'executor', profileHint: 'claude', name: 'corretor-backend' },
    ],
    intake: [
      { id: 'stack-endpoints', label: 'Produto/stack e endpoints críticos' },
      { id: 'multi-tenant', label: 'Multi-tenant?' },
      { id: 'escopo', label: 'Escopo', value: 'OWASP API Top 10 em auth + isolamento multi-tenant + webhooks' },
    ],
    gates: [
      { id: 'veredito', label: 'Aprovar veredito de segurança antes das correções' },
      { id: 're-auditoria', label: 'Aprovar re-auditoria antes do merge' },
    ],
    builtin: true,
    createdAt: CREATED_AT,
    updatedAt: CREATED_AT,
  },
  {
    id: 'builtin-autopilot',
    name: 'Autopilot',
    description:
      'Squad que investiga uma automação recorrente e a entrega como artefato final: um cron_create instalado ' +
      '(o maestro deve chamar cron_create ao final, não só descrever a automação).',
    mode: 'squad',
    roster: [
      { role: 'orchestrator', profileHint: 'claude', name: 'maestro' },
      { role: 'scout', profileHint: 'claude', name: 'scout-fontes' },
      { role: 'executor', profileHint: 'claude', name: 'backend' },
      { role: 'reviewer', profileHint: 'claude', name: 'qa' },
    ],
    intake: [
      { id: 'automatizar', label: 'O que automatizar + frequência' },
      { id: 'fonte-dados', label: 'Fonte de dados (própria/autorizada?)' },
      { id: 'exemplo-output', label: 'Exemplo exato do output' },
      { id: 'destino', label: 'Destino do resultado' },
    ],
    gates: [
      { id: 'amostra', label: 'Aprovar amostra real da fonte antes de codar' },
      { id: 'execucao-real', label: 'Aprovar 1 execução real antes de instalar' },
    ],
    builtin: true,
    createdAt: CREATED_AT,
    updatedAt: CREATED_AT,
  },
]
