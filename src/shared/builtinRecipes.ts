// F8 §4.2 — receitas da casa (squads de referência), como dados (mesma filosofia dos
// templates de discussão em ./discussion/templates.ts). ids estáveis prefixados `builtin-`;
// somente-leitura (RecipesStore/recipe_save recusam save/delete nesses ids).
// Cobre os 9 tipos do harness automático (fix/feature/refactor/investigate/review/test/
// docs/design/ops) + casos de produto (site, segurança, autopilot).
import type { Recipe } from './recipes'

const CREATED_AT = 1768953600000 // fixo (data do design doc) — builtins não têm histórico real

function builtin(r: Omit<Recipe, 'builtin' | 'createdAt' | 'updatedAt'>): Recipe {
  return { ...r, builtin: true, createdAt: CREATED_AT, updatedAt: CREATED_AT }
}

export const BUILTIN_RECIPES: Recipe[] = [
  // ── design (Awwwards-inspired) ────────────────────────────────────────────
  builtin({
    id: 'builtin-site-factory',
    name: 'Site Factory',
    description:
      'Squad premium para landing/site de marketing com barra Awwwards: inspira-se em Sites of the Day ' +
      '(tipografia ousada, narrativa above-the-fold, motion com propósito, hierarquia, mobile-first), ' +
      'sem copiar marca/layout de terceiros. O maestro SÓ orquestra subagentes — nunca implementa. ' +
      'Fluxo: (1) scout de DNA + referências Awwwards → (2) styleboard/art direction → gate → ' +
      '(3) copy → (4) build landing → (5) assets se faltar mídia → (6) QA visual Awwwards. ' +
      'Fontes de inspiração: https://www.awwwards.com/websites/sites_of_the_day/ e ' +
      'https://www.awwwards.com/websites/single-page/ — extrair princípios, não clonar sites.',
    mode: 'squad',
    roster: [
      { role: 'orchestrator', profileHint: 'claude', name: 'maestro' },
      { role: 'scout', profileHint: 'claude', name: 'design-scout' },
      { role: 'executor', profileHint: 'claude', name: 'art-director' },
      { role: 'executor', profileHint: 'claude', name: 'copywriter' },
      { role: 'executor', profileHint: 'claude', name: 'landing-builder' },
      { role: 'executor', profileHint: 'claude', name: 'asset-director' },
      { role: 'reviewer', profileHint: 'claude', name: 'qa-visual' },
    ],
    intake: [
      { id: 'publico-alvo', label: 'Público-alvo (quem chega na página e o que já sabe)' },
      { id: 'proposta-valor', label: 'Proposta de valor em 1 frase + CTA principal (o que acontece ao clicar)' },
      { id: 'tom-marca', label: 'Tom da marca (ex.: editorial, industrial, lúdico, luxury tech)' },
      {
        id: 'secoes',
        label: 'Seções desejadas (ordem = narrativa)',
        value: 'hero com promessa, prova social, como funciona, diferenciais, objeções/FAQ, CTA final',
      },
      {
        id: 'refs-awwwards',
        label: 'URLs de referência (Awwwards SOTD / single-page ou equivalentes)',
        value:
          'https://www.awwwards.com/websites/sites_of_the_day/ · https://www.awwwards.com/websites/single-page/',
      },
      {
        id: 'principios-inspiracao',
        label: 'O que extrair das refs (não copiar)',
        value:
          'tipografia ousada; ritmo de scroll; hierarquia acima da dobra; microinteração com propósito; grid/espaço negativo; performance',
      },
      { id: 'url-conteudo', label: 'URL ou pasta com conteúdo real (textos, logos, depoimentos) — sem inventar prova social' },
      { id: 'restricoes-tecnicas', label: 'Stack/constraints (HTML estático, Next, CMS, sem WebGL, etc.)', value: 'mobile-first; sem dependência de libs pesadas sem necessidade' },
      { id: 'dominio', label: 'Destino do deploy/preview', value: 'preview local ou pasta do projeto' },
    ],
    gates: [
      {
        id: 'inspiracao-styleboard',
        label: 'Aprovar moodboard Awwwards (3–5 princípios + paleta/tipo/motion) antes de qualquer build',
        afterPhase: 'direcao-arte',
      },
      {
        id: 'copy-hero',
        label: 'Aprovar copy do hero + CTA (promessa em ≤3s) antes do polimento visual final',
        afterPhase: 'copy',
      },
      {
        id: 'qa-awwwards',
        label: 'Aprovar QA visual (desktop+mobile) com checklist Awwwards/conversão antes da entrega',
      },
    ],
  }),

  // ── review + risco:alto ───────────────────────────────────────────────────
  builtin({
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
  }),

  // ── ops + cron ────────────────────────────────────────────────────────────
  builtin({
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
  }),

  // ── fix ───────────────────────────────────────────────────────────────────
  builtin({
    id: 'builtin-triagem-bug',
    name: 'Triagem de Bug',
    description:
      'Squad de correção com harness fix: o maestro só orquestra subagentes. ' +
      '(1) scout reproduz e evidencia → gate → (2) executor corrige com teste que falha antes/passa depois → ' +
      '(3) reviewer valida. Proibido “corrigir de olho” sem repro.',
    mode: 'squad',
    roster: [
      { role: 'orchestrator', profileHint: 'claude', name: 'maestro' },
      { role: 'scout', profileHint: 'claude', name: 'reprodutor' },
      { role: 'executor', profileHint: 'claude', name: 'corretor' },
      { role: 'reviewer', profileHint: 'claude', name: 'revisor' },
    ],
    intake: [
      { id: 'sintoma', label: 'O que está errado (comportamento observado vs. esperado)' },
      { id: 'passos-repro', label: 'Passos para reproduzir, se já conhecidos' },
      { id: 'comando-verificacao', label: 'Comando que prova a correção (ex.: suíte/teste específico)' },
      { id: 'impacto', label: 'Quem é afetado / severidade (bloqueia produção?)' },
    ],
    gates: [
      { id: 'repro-confirmada', label: 'Aprovar a reprodução confirmada (com evidência) antes de corrigir', afterPhase: 'reproducao' },
      { id: 'revisao-correcao', label: 'Aprovar a revisão (teste vermelho→verde) antes de considerar pronta' },
    ],
  }),

  // ── feature ───────────────────────────────────────────────────────────────
  builtin({
    id: 'builtin-feature-vertical',
    name: 'Feature Vertical',
    description:
      'Squad de feature com harness forte: maestro só orquestra. ' +
      '(1) scout mapeia o que existe → (2) contrato/plano → gate → (3) implementador → (4) revisor contra o contrato. ' +
      'Escopo fora da lista não entra nesta entrega.',
    mode: 'squad',
    roster: [
      { role: 'orchestrator', profileHint: 'claude', name: 'maestro' },
      { role: 'scout', profileHint: 'claude', name: 'mapeador' },
      { role: 'executor', profileHint: 'claude', name: 'implementador' },
      { role: 'reviewer', profileHint: 'claude', name: 'revisor' },
    ],
    intake: [
      { id: 'objetivo', label: 'Resultado observável quando a feature estiver pronta' },
      { id: 'contrato', label: 'Contrato esperado (rota/payload/schema/UI), se já tiver forma' },
      { id: 'fora-de-escopo', label: 'O que NÃO entra nesta entrega' },
      { id: 'verificacao', label: 'Como provar (teste/comando/checklist) no fim' },
    ],
    gates: [
      { id: 'plano', label: 'Aprovar plano e contrato antes de codar', afterPhase: 'plano' },
      { id: 'revisao-contrato', label: 'Aprovar revisão do diff contra o contrato combinado' },
    ],
  }),

  // ── investigate ───────────────────────────────────────────────────────────
  builtin({
    id: 'builtin-investigacao',
    name: 'Investigação',
    description:
      'Squad para responder uma pergunta técnica com evidência antes de qualquer decisão de código: ' +
      'dois scouts investigam em paralelo (nunca editam) e o orquestrador sintetiza o relatório.',
    mode: 'squad',
    roster: [
      { role: 'orchestrator', profileHint: 'claude', name: 'maestro' },
      { role: 'scout', profileHint: 'claude', name: 'scout-a' },
      { role: 'scout', profileHint: 'claude', name: 'scout-b' },
    ],
    intake: [
      { id: 'pergunta', label: 'Pergunta exata a responder' },
      { id: 'hipoteses', label: 'Hipóteses já cogitadas, se houver' },
      { id: 'decisao-pendente', label: 'Que decisão depende dessa resposta' },
    ],
    gates: [
      { id: 'relatorio-aprovado', label: 'Aprovar o relatório (com evidência) antes de qualquer edição de código' },
    ],
  }),

  // ── review ────────────────────────────────────────────────────────────────
  builtin({
    id: 'builtin-review-pr',
    name: 'Auditoria de Review (PR)',
    description:
      'Squad para julgar um diff/PR pronto contra critérios em paralelo (correção funcional e segurança) ' +
      'e emitir um veredito único antes do merge — sem aplicar correções.',
    mode: 'squad',
    roster: [
      { role: 'orchestrator', profileHint: 'claude', name: 'maestro' },
      { role: 'reviewer', profileHint: 'claude', name: 'revisor-correcao' },
      { role: 'reviewer', profileHint: 'claude', name: 'revisor-seguranca' },
    ],
    intake: [
      { id: 'alvo', label: 'PR/diff/branch a revisar' },
      { id: 'criterio-aceite', label: 'Critério de aceite ou contrato que o código precisa respeitar' },
    ],
    gates: [
      { id: 'veredito', label: 'Aprovar o veredito consolidado antes do merge' },
    ],
  }),

  // ── refactor ──────────────────────────────────────────────────────────────
  builtin({
    id: 'builtin-refactor-seguro',
    name: 'Refatoração Segura',
    description:
      'Squad para mudar estrutura/desempenho sem alterar comportamento externo: mapeia o que mexe, ' +
      'refatora com suíte verde como juiz, e revisa que nada “de brinde” mudou no contrato.',
    mode: 'squad',
    roster: [
      { role: 'orchestrator', profileHint: 'claude', name: 'maestro' },
      { role: 'scout', profileHint: 'claude', name: 'mapeador' },
      { role: 'executor', profileHint: 'claude', name: 'refatorador' },
      { role: 'reviewer', profileHint: 'claude', name: 'revisor' },
    ],
    intake: [
      { id: 'alvo', label: 'O que refatorar (módulo/arquivo/camada) e por quê' },
      { id: 'invariantes', label: 'O que NÃO pode mudar no comportamento externo' },
      { id: 'comando-suite', label: 'Comando da suíte que deve ficar verde antes e depois' },
    ],
    gates: [
      { id: 'suite-antes', label: 'Confirmar suíte verde no baseline (antes de editar)' },
      { id: 'suite-depois', label: 'Aprovar suíte verde depois + diff sem mudança de contrato' },
    ],
  }),

  // ── test ──────────────────────────────────────────────────────────────────
  builtin({
    id: 'builtin-cobertura-testes',
    name: 'Cobertura de Testes',
    description:
      'Squad para cobrir com testes automatizados comportamento que já existe: mapeia caminhos ' +
      'críticos, escreve testes que falham se o código regredir, e revisa se detectam regressão de verdade.',
    mode: 'squad',
    roster: [
      { role: 'orchestrator', profileHint: 'claude', name: 'maestro' },
      { role: 'scout', profileHint: 'claude', name: 'mapeador-caminhos' },
      { role: 'executor', profileHint: 'claude', name: 'test-writer' },
      { role: 'reviewer', profileHint: 'claude', name: 'revisor-testes' },
    ],
    intake: [
      { id: 'comportamento', label: 'Comportamento a cobrir (já existe no código)' },
      { id: 'framework', label: 'Framework/comando de teste do projeto' },
      { id: 'bordas', label: 'Bordas/erros que devem ser cobertos' },
    ],
    gates: [
      { id: 'mapa-caminhos', label: 'Aprovar mapa de caminhos críticos antes de escrever testes' },
      { id: 'prova-regressao', label: 'Aprovar prova de que os testes detectam regressão' },
    ],
  }),

  // ── docs ──────────────────────────────────────────────────────────────────
  builtin({
    id: 'builtin-docs-release',
    name: 'Docs de Release',
    description:
      'Squad para texto técnico derivado do código (README, changelog, descrição de PR/ADR): ' +
      'levanta o que mudou de verdade e escreve docs verificáveis — sem inventar flag/rota.',
    mode: 'squad',
    roster: [
      { role: 'orchestrator', profileHint: 'claude', name: 'maestro' },
      { role: 'scout', profileHint: 'claude', name: 'levantador' },
      { role: 'executor', profileHint: 'claude', name: 'redator' },
      { role: 'reviewer', profileHint: 'claude', name: 'revisor-docs' },
    ],
    intake: [
      { id: 'artefatos', label: 'Quais docs atualizar (README, CHANGELOG, PR, ADR…)' },
      { id: 'escopo-mudanca', label: 'O que mudou nesta release / branch' },
      { id: 'publico', label: 'Público-alvo do texto (dev, usuário, ops)' },
    ],
    gates: [
      { id: 'fatos', label: 'Aprovar lista de fatos verificados no código antes de redigir' },
      { id: 'revisao-docs', label: 'Aprovar docs finais (cada comando/rota citado existe)' },
    ],
  }),

  // ── ops ───────────────────────────────────────────────────────────────────
  builtin({
    id: 'builtin-ops-ci',
    name: 'Ops / CI',
    description:
      'Squad para mudança mecânica de dependência, build, CI ou config: planeja o impacto, ' +
      'aplica o mínimo, prova pipeline/instalação limpa e só então libera lockfile/workflow.',
    mode: 'squad',
    roster: [
      { role: 'orchestrator', profileHint: 'claude', name: 'maestro' },
      { role: 'scout', profileHint: 'claude', name: 'mapeador-deps' },
      { role: 'executor', profileHint: 'claude', name: 'ops' },
      { role: 'reviewer', profileHint: 'claude', name: 'revisor-ops' },
    ],
    intake: [
      { id: 'mudanca', label: 'O que mudar (dep, workflow, config, versão) e por quê' },
      { id: 'risco', label: 'O que pode quebrar (lockfile, deploy, ambientes)' },
      { id: 'prova', label: 'Como provar (comando de install/build/CI local)' },
    ],
    gates: [
      { id: 'plano-ops', label: 'Aprovar plano antes de tocar lockfile/CI', afterPhase: 'plano' },
      { id: 'pipeline-verde', label: 'Aprovar pipeline/instalação limpa antes do merge' },
    ],
  }),
]
