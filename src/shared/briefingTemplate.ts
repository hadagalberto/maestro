// F8 (Harness automático) — template de briefing (design .maestro-research/HARNESS-AUTOMATICO.md
// §6). PURO: monta o texto final a partir do intake + classificação (tipo/complexidade/tags) +
// harness efetivo. Corta por complexidade (§6.2), varia por tipo (§6.3 — via
// harness[type].briefingProfile, já em harnessTable.ts) e endurece o bloco "Não fazer" quando
// a tag risco:alto está presente. Texto 100% nosso — a pesquisa entrou só como estrutura
// (blocos nomeados, critério verificável, evidência em vez de afirmação), nenhuma prosa de
// terceiro foi reaproveitada (ver §10 do design).

import type { Complexity, TaskTag, TaskType } from './taskTypes'
import type { HarnessEntry, HarnessTableEntries } from './harnessTable'
import { DEFAULT_HARNESS_TABLE } from './harnessTable'

const COMPLEXITY_RANK: Record<Complexity, number> = {
  trivial: 0,
  simples: 1,
  media: 2,
  complexa: 3,
  fronteira: 4,
}

/** Campos livres — todos opcionais. Ausente cai no default do tipo (harness[type].briefingProfile)
 *  ou em texto genérico quando o tipo não foi classificado (type === null). */
export interface BriefingExtras {
  contexto?: string
  escopoDentro?: string[]
  escopoFora?: string[]
  /** cada item já em texto livre (ex. "Dado X, quando Y, então Z"); vazio → critério genérico */
  criterios?: string[]
  restricoes?: string[]
  /** comandos/verificações concretas; vazio → default do tipo (ou texto genérico) */
  verificacao?: string[]
  entregavel?: string
  naoFazerSempre?: string[]
  naoFazerPerguntar?: string[]
  naoFazerNunca?: string[]
}

export interface BuildBriefingInput {
  /** único campo obrigatório — vira a base do bloco Objetivo */
  intake: string
  type: TaskType | null
  complexity: Complexity
  tags: readonly TaskTag[]
  extras?: BriefingExtras
}

function isMinimal(complexity: Complexity): boolean {
  return COMPLEXITY_RANK[complexity] <= COMPLEXITY_RANK.simples
}

function bullets(items: readonly string[] | undefined): string[] {
  return (items ?? []).filter((i) => i.trim().length > 0).map((i) => `- ${i.trim()}`)
}

function block(title: string, lines: readonly string[]): string {
  return [`## ${title}`, ...lines].join('\n')
}

function genericVerificacao(): string {
  return 'rode o comando que prova o resultado e cole a saída aqui — não afirme que funciona, mostre'
}

function genericEntregavel(): string {
  return 'status, resumo (≤3 linhas) e artefatos (caminhos reais); nextSteps quando houver bloqueio'
}

/**
 * PURO. Monta o briefing em Markdown com os 8 blocos do design (§6.1), cortado por
 * complexidade (§6.2: `complexity <= simples` usa só Objetivo/Critérios/Verificação/Entregável)
 * e endurecido por risco (`risco:alto` força o bloco "Não fazer" mesmo no corte mínimo e exige
 * comando real no bloco Verificação). `harness` é a tabela efetiva (builtin ⊕ override do
 * usuário) — passe `effectiveHarness(override)` quando houver; default é a tabela builtin.
 */
export function buildBriefing(
  input: BuildBriefingInput,
  harness: HarnessTableEntries = DEFAULT_HARNESS_TABLE,
): string {
  const { intake, type, complexity, tags, extras } = input
  const entry: HarnessEntry | null = type ? harness[type] : null
  const minimal = isMinimal(complexity)
  const riscoAlto = tags.includes('risco:alto')
  const objetivo = intake.trim() || '(objetivo não informado — descreva o resultado observável esperado ao terminar)'

  const sections: string[] = []

  // bloco 1 — Contexto (fora do corte mínimo)
  if (!minimal) {
    const contextoLines = extras?.contexto
      ? [extras.contexto.trim()]
      : ['(sem contexto adicional registrado — o objetivo abaixo é a única base disponível)']
    sections.push(block('Contexto', contextoLines))
  }

  // bloco 2 — Objetivo (sempre; único bloco obrigatório de verdade)
  sections.push(block('Objetivo', [objetivo]))

  // bloco 3 — Escopo (fora do corte mínimo)
  if (!minimal) {
    const dentro = bullets(extras?.escopoDentro)
    const fora = bullets(extras?.escopoFora)
    sections.push(block('Escopo', [
      '**Dentro:**',
      ...(dentro.length > 0 ? dentro : ['- (a definir pelo agente a partir do objetivo)']),
      '**Fora:**',
      ...(fora.length > 0 ? fora : ['- (nada explicitamente excluído — pergunte antes de extrapolar)']),
    ]))
  }

  // bloco 4 — Critérios de aceite (sempre; 1–3 no corte mínimo, o resto no cheio)
  const criteriosRaw = bullets(extras?.criterios)
  const criteriosDefault = [
    '- Dado o estado atual, quando o objetivo acima for cumprido, então o comportamento observável muda de forma verificável (ver bloco Verificação)',
  ]
  const criterios = criteriosRaw.length > 0 ? criteriosRaw : criteriosDefault
  sections.push(block('Critérios de aceite', minimal ? criterios.slice(0, 3) : criterios))

  // bloco 5 — Restrições (fora do corte mínimo)
  if (!minimal) {
    const restricoes = bullets(extras?.restricoes)
    const enfase = entry?.briefingProfile.enfase
    const restricaoLines = [...restricoes]
    if (enfase) restricaoLines.push(`- ${enfase}`)
    if (restricaoLines.length === 0) restricaoLines.push('- siga os padrões já existentes no repo para este tipo de mudança')
    sections.push(block('Restrições', restricaoLines))
  }

  // bloco 6 — Verificação (sempre; regra dura: cole a saída, não afirme o resultado)
  const verificacaoBase = extras?.verificacao && extras.verificacao.length > 0
    ? bullets(extras.verificacao)
    : [`- ${entry?.briefingProfile.verificacao ?? genericVerificacao()}`]
  const verificacaoLines = [
    ...verificacaoBase,
    '- regra dura: cole a saída do comando executado — nunca afirme que "passou"/"funciona" sem mostrar',
  ]
  if (riscoAlto) {
    verificacaoLines.push('- risco:alto: cite o comando REAL executado (nunca "rodar os testes" genérico) e anexe a saída completa')
  }
  sections.push(block('Verificação', verificacaoLines))

  // bloco 7 — Entregável (sempre)
  const entregavelBase = extras?.entregavel?.trim() || entry?.briefingProfile.entregavel || genericEntregavel()
  sections.push(block('Entregável', [`- ${entregavelBase}`, '- entregue via handoff_submit']))

  // bloco 8 — Não fazer (fora do corte mínimo, EXCETO quando risco:alto — aí é obrigatório
  // em qualquer complexidade, §6.2)
  if (!minimal || riscoAlto) {
    const sempre = bullets(extras?.naoFazerSempre)
    const perguntar = bullets(extras?.naoFazerPerguntar)
    const nunca = bullets(extras?.naoFazerNunca)
    const naoFazerLines = [
      '✅ faça sem perguntar:',
      ...(sempre.length > 0 ? sempre : ['- o que está claramente dentro do escopo/objetivo acima']),
      '⚠️ pergunte antes:',
      ...(perguntar.length > 0 ? perguntar : ['- qualquer mudança fora do escopo declarado']),
      '⛔ nunca:',
      ...(nunca.length > 0 ? nunca : ['- inventar comando, rota ou arquivo que não existe no repo']),
    ]
    if (riscoAlto) {
      naoFazerLines.push('⛔ nunca (risco:alto): seguir em frente sem aprovação humana em auth/pagamento/dado de cliente/produção/segredo')
    }
    sections.push(block('Não fazer', naoFazerLines))
  }

  return sections.join('\n\n')
}
