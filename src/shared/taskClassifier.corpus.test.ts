// F8 (Harness automático) — corpus de ouro (design §4, plano H2). ~40 intakes rotulados à
// mão, PT e EN, com 5 adversariais. Mede acurácia de tipo e trava um piso nos NÃO-adversariais
// (§8 do plano: se não bater, ajusta-se PESO no classificador, nunca o corpus).
import { describe, it, expect } from 'vitest'
import { classify } from './taskClassifier'
import type { TaskType, TaskTag } from './taskTypes'

interface Case {
  label: string
  intake: string
  // null só é válido em casos adversariais: é o piso duro do classificador (s1 < 3) fazendo
  // o trabalho dele — "não sei" é a resposta certa quando não há sinal suficiente (design §4.2).
  type: TaskType | null
  tags?: TaskTag[]           // tags que DEVEM aparecer (subset check)
  adversarial?: boolean      // não entra no piso de acurácia; documentado à parte
  note?: string
}

const CASES: Case[] = [
  // ── fix (PT/EN) ──────────────────────────────────────────────────────────────────────
  { label: 'fix-pt-1', type: 'fix', tags: ['risco:alto'],
    intake: 'Corrigir o bug que quebra o login quando a senha tem caractere especial' },
  { label: 'fix-en-1', type: 'fix',
    intake: 'Fix the crash when uploading a file larger than 10MB' },
  { label: 'fix-pt-2', type: 'fix',
    intake: 'Consertar o botão de checkout que não responde ao clique no Safari' },
  { label: 'fix-en-2', type: 'fix',
    intake: 'The API returns TypeError: cannot read property "id" of undefined when the cart is empty' },
  { label: 'fix-pt-3', type: 'fix',
    intake: 'Corrigir: exit code 1 ao rodar `npm run build`, stack trace aponta para webpack.config.js' },

  // ── feature (PT/EN) ──────────────────────────────────────────────────────────────────
  { label: 'feature-pt-1', type: 'feature',
    intake: 'Adicionar suporte a modo escuro no dashboard' },
  { label: 'feature-en-1', type: 'feature',
    intake: 'Add CSV export to the orders page' },
  { label: 'feature-pt-2', type: 'feature', tags: ['risco:alto'],
    intake: 'Implementar autenticação via OAuth2 para login social' },
  { label: 'feature-en-2', type: 'feature',
    intake: 'Create a new endpoint that lists the last 10 invoices per customer' },
  { label: 'feature-pt-3', type: 'feature',
    intake: 'Criar uma tela de onboarding com 3 passos para novos usuários' },

  // ── refactor (PT/EN) ─────────────────────────────────────────────────────────────────
  { label: 'refactor-pt-1', type: 'refactor', tags: ['risco:alto'],
    intake: 'Refatorar o módulo de pagamentos para extrair a lógica de cálculo de taxas' },
  { label: 'refactor-en-1', type: 'refactor',
    intake: 'Refactor the middleware chain to remove duplicated logic' },
  { label: 'refactor-pt-2', type: 'refactor',
    intake: 'Simplificar a função de parsing do CSV, hoje tem 6 níveis de indentação' },
  { label: 'refactor-en-2', type: 'refactor',
    intake: 'Optimize the query on the reports page — lighthouse aponta p95 alto' },

  // ── investigate (PT/EN) ──────────────────────────────────────────────────────────────
  { label: 'investigate-pt-1', type: 'investigate',
    intake: 'Investigar por que o worker de fila trava depois de 2 horas rodando' },
  { label: 'investigate-en-1', type: 'investigate',
    intake: 'Why does the build take 12 minutes on CI but 2 minutes locally?' },
  { label: 'investigate-pt-2', type: 'investigate',
    intake: 'Descobrir onde o token de sessão é gerado nesse projeto, não sei onde procurar' },
  { label: 'investigate-en-2', type: 'investigate',
    intake: 'Compare the two caching strategies and evaluate which one fits our read pattern' },
  { label: 'investigate-pt-3', type: 'investigate',
    intake: 'Por que o relatório mensal está somando valores duplicados?' },

  // ── review (PT/EN) ───────────────────────────────────────────────────────────────────
  { label: 'review-pt-1', type: 'review', tags: ['risco:alto'],
    intake: 'Revisar o diff do PR #452 procurando vulnerabilidade de injeção SQL (OWASP)' },
  { label: 'review-en-1', type: 'review',
    intake: 'Review this PR for accessibility issues — check contrast and WCAG compliance' },
  { label: 'review-pt-2', type: 'review',
    intake: 'Auditar os endpoints de billing contra o OWASP API Top 10' },
  { label: 'review-en-2', type: 'review', tags: ['risco:alto'],
    intake: 'Audit auth.ts for XSS and check if any token exposto ficou hardcoded' },

  // ── test (PT/EN) ─────────────────────────────────────────────────────────────────────
  { label: 'test-pt-1', type: 'test',
    intake: 'Testar o fluxo de cadastro cobrindo o caso de e-mail duplicado' },
  { label: 'test-en-1', type: 'test',
    intake: 'Add coverage for the discount calculator, focusing on __tests__/discount.test.ts' },
  { label: 'test-pt-2', type: 'test',
    intake: 'Cobrir com testes a função de validação de CPF' },

  // ── docs (PT/EN) ─────────────────────────────────────────────────────────────────────
  { label: 'docs-pt-1', type: 'docs',
    intake: 'Documentar o processo de deploy no README.md' },
  { label: 'docs-en-1', type: 'docs',
    intake: 'Update the CHANGELOG.md with the changes from this release' },
  { label: 'docs-pt-2', type: 'docs',
    intake: 'Escrever um ADR explicando por que trocamos de REST para GraphQL' },

  // ── design (PT/EN) ───────────────────────────────────────────────────────────────────
  { label: 'design-pt-1', type: 'design',
    intake: 'Desenhar a landing page com hero, prova social e CTA final, referência em figma.com/file/abc' },
  { label: 'design-en-1', type: 'design',
    intake: 'Style the pricing table in pricing.tsx and pricing.css to match figma.com/file/xyz' },
  { label: 'design-pt-2', type: 'design',
    intake: 'Criar o mockup do novo dashboard de métricas' },

  // ── ops (PT/EN) ──────────────────────────────────────────────────────────────────────
  { label: 'ops-pt-1', type: 'ops',
    intake: 'Atualizar a versão do Node no package.json e no workflow do .github/workflows/ci.yml' },
  { label: 'ops-en-1', type: 'ops',
    intake: 'Bump the eslint dependency in package-lock.json to fix the audit warning' },
  { label: 'ops-pt-2', type: 'ops',
    intake: 'Configurar o pipeline de CI para rodar os testes em paralelo' },
  { label: 'ops-en-2', type: 'ops',
    intake: 'Migrate the build script from webpack to vite' },

  // ── mais casos simples/triviais (pisos de complexidade) ─────────────────────────────
  { label: 'fix-trivial', type: 'fix',
    intake: 'Corrigir o typo em src/utils/format.ts linha 12, `retun` deveria ser `return`' },
  { label: 'docs-trivial', type: 'docs',
    intake: 'Corrigir link quebrado no README.md que aponta para a doc antiga' },

  // ── ADVERSARIAIS (5) — não entram no piso de acurácia ────────────────────────────────
  {
    label: 'adversarial-curto-dificil', adversarial: true, type: null,
    note: 'curto mas difícil: sem verbo, sem caminho, só uma pergunta de 1 sinal (peso 2) — ' +
      'abaixo do piso duro (s1 < 3). É o guard-rail funcionando: melhor admitir incerteza do ' +
      'que chutar entre "investigar por quê" e "corrigir o quê" com uma frase desse tamanho',
    intake: 'Por que isso é lento?',
  },
  {
    label: 'adversarial-longo-trivial', adversarial: true, type: 'fix',
    note: 'longo mas trivial: a instrução real (corrigir 1 typo) vem logo no início — o resto é ' +
      'contexto narrativo. Mesmo com > 1500 chars (peso +1, deliberadamente fraco por design) e ' +
      'com verificação + repro declaradas (pesos negativos), a complexidade calculada fica baixa: ' +
      'o comprimento não deveria dominar a leitura, e aqui não domina',
    intake:
      'Corrigir o typo no label do botão em src/components/Footer.tsx linha 40, onde está escrito ' +
      '"Entar" e deveria ser "Entrar". Passos para reproduzir: abrir a home, rolar até o rodapé, ' +
      'ver o botão de login. `npm test` tem que passar depois da correção. ' +
      'Aqui vai bastante contexto sobre o histórico do projeto e como esse componente foi escrito há ' +
      'dois anos por uma equipe que já não está mais aqui, e sobre como o time atual tem tentado ' +
      'entender as decisões tomadas na época sem muita documentação disponível — nenhuma dessas ' +
      'frases muda o que precisa ser feito, só enche linguiça para passar de 1500 caracteres e testar ' +
      'se o classificador resiste à tentação de tratar "texto longo" como sinônimo de "tarefa difícil". ' +
      'Mais uma frase de enchimento sobre reuniões antigas, decisões de arquitetura de outra época e ' +
      'contexto que ninguém vai ler, só para garantir que passamos do limiar de 1500 caracteres do sinal fraco.',
  },
  {
    label: 'adversarial-pergunta-que-e-fix', adversarial: true, type: 'fix',
    note: 'pergunta na superfície, mas cola stack trace — evidência de defeito vence a forma interrogativa',
    intake: 'Alguém sabe por que isso dá TypeError: cannot read properties of undefined (reading "map")?',
  },
  {
    label: 'adversarial-review-vs-fix-seguranca', adversarial: true, type: 'review',
    note: 'pedido de segurança sem reprodução nem diff-alvo é auditoria (review), não correção — a correção só vem depois do veredito',
    intake: 'Preciso saber se o endpoint de reset de senha está vulnerável a OWASP API Top 10 antes de decidirmos o que fazer',
    tags: ['risco:alto'],
  },
  {
    label: 'adversarial-vago-sem-criterio', adversarial: true, type: null,
    note: '"melhorar"/"dar uma olhada" sem verbo de ação nem artefato citado é ambíguo por ' +
      'construção — o único sinal que casa é o de ambiguidade (peso 2, mira complexidade, não ' +
      'tipo). Abaixo do piso duro: o classificador corretamente se recusa a chutar entre ' +
      '"refactor" (é sobre performance) e "investigate" (ninguém sabe por que está lento ainda)',
    intake: 'Dar uma olhada na página de relatórios e melhorar isso, tá lenta',
  },
]

describe('taskClassifier — corpus de ouro', () => {
  const nonAdversarial = CASES.filter((c) => !c.adversarial)
  const adversarial = CASES.filter((c) => c.adversarial)

  it(`piso de acurácia de tipo nos ${nonAdversarial.length} casos não-adversariais (>= 80%)`, () => {
    const misses: string[] = []
    for (const c of nonAdversarial) {
      const result = classify(c.intake)
      if (result.type !== c.type) {
        misses.push(`${c.label}: esperado ${c.type}, obtido ${result.type} (signals: ${result.signals.slice(0, 3).map((s) => s.id).join(', ')})`)
      }
    }
    const accuracy = (nonAdversarial.length - misses.length) / nonAdversarial.length
    expect(accuracy, `acurácia ${accuracy.toFixed(2)} — falhas:\n${misses.join('\n')}`).toBeGreaterThanOrEqual(0.8)
  })

  it('determinismo: rodar o corpus 2x produz exatamente o mesmo resultado', () => {
    for (const c of CASES) {
      const a = classify(c.intake)
      const b = classify(c.intake)
      expect(b).toEqual(a)
    }
  })

  it('tags esperadas aparecem quando declaradas no caso', () => {
    for (const c of nonAdversarial) {
      if (!c.tags) continue
      const result = classify(c.intake)
      for (const tag of c.tags) {
        expect(result.tags, `${c.label} deveria ter tag ${tag}`).toContain(tag)
      }
    }
  })

  it('confiança é 0 e type é null quando não há sinal nenhum (piso duro, s1 < 3)', () => {
    const result = classify('oi tudo bem')
    expect(result.type).toBeNull()
    expect(result.confidence).toBe(0)
  })

  it('source é sempre "heuristica" nesta camada', () => {
    for (const c of CASES) {
      expect(classify(c.intake).source).toBe('heuristica')
    }
  })

  describe('adversariais (documentados, não travam piso — só relato de comportamento)', () => {
    for (const c of adversarial) {
      it(`${c.label}: ${c.note}`, () => {
        const result = classify(c.intake)
        // adversariais são medidos e reportados, não travados: falha aqui é sinal de
        // regressão real no classificador, mas a mensagem explica a expectativa.
        expect(result.type, `esperado ${c.type}, obtido ${result.type} (signals: ${result.signals.slice(0, 4).map((s) => `${s.id}=${s.weight}`).join(', ')})`).toBe(c.type)
      })
    }
  })
})
