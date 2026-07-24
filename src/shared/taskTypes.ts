// F8 (Harness automático) — taxonomia (design .maestro-research/HARNESS-AUTOMATICO.md §2, §4.3).
// Puro: só tipos + tabelas constantes, sem I/O. Base do classificador (taskClassifier.ts) e
// da tabela tipo→harness (harnessTable.ts).

/**
 * Nove tipos de tarefa. Base: vocabulário do Conventional Commits (CC BY 3.0), consolidado
 * onde é granular demais para roteamento (style/build/ci/chore → `ops`) e estendido onde é
 * cego — commits só existem depois do código, metade do trabalho de um squad é antes dele
 * (investigar, revisar, desenhar). Definição operacional de cada um:
 */
export type TaskType =
  /** comportamento observável diverge do esperado e existe (ou dá para produzir) reprodução */
  | 'fix'
  /** capacidade que não existe passa a existir; muda o contrato externo do sistema */
  | 'feature'
  /** estrutura/desempenho muda, comportamento externo não; inclui perf e migração mecânica de API */
  | 'refactor'
  /** a saída é conhecimento ou decisão, não diff */
  | 'investigate'
  /** julgar artefato pronto contra um critério e emitir veredito */
  | 'review'
  /** cobrir com verificação automatizada comportamento que já existe */
  | 'test'
  /** texto técnico derivado do código */
  | 'docs'
  /** artefato visual, de interação ou de copy; critério parcialmente subjetivo */
  | 'design'
  /** mudança mecânica de dependência, build, CI, config, versão */
  | 'ops'

export const TASK_TYPES: readonly TaskType[] = [
  'fix', 'feature', 'refactor', 'investigate', 'review', 'test', 'docs', 'design', 'ops',
]

/**
 * Modificadores ortogonais — não são tipos, são tags que qualquer tipo pode carregar.
 * Uma auditoria de segurança é um `review` com `risco:alto`; corrigir a vulnerabilidade
 * achada é um `fix` com `risco:alto` — harnesses diferentes para o mesmo modificador.
 */
export type TaskTag =
  /** toca autenticação, autorização, pagamento, dado de cliente, migração de banco, segredo
   *  ou produção. Sobe effort, força gate humano, proíbe `executor` sem revisão posterior. */
  | 'risco:alto'
  /** mais de ~5 arquivos ou "todo o projeto" */
  | 'escopo:amplo'
  /** a tarefa é um item de um lote homogêneo (ex.: 2000 arquivos a migrar). Desce effort/tier */
  | 'fanout'
  /** o agente vai trabalhar em código que ninguém no squad mapeou ainda */
  | 'desconhecido'

export const TASK_TAGS: readonly TaskTag[] = ['risco:alto', 'escopo:amplo', 'fanout', 'desconhecido']

/** Eixo independente do tipo: t-shirt sizing não escala linear em trabalho agentic — um
 *  prompt curto pode ser `fronteira`, um prompt longo pode ser boilerplate `trivial`. */
export type Complexity = 'trivial' | 'simples' | 'media' | 'complexa' | 'fronteira'

export const COMPLEXITIES: readonly Complexity[] = ['trivial', 'simples', 'media', 'complexa', 'fronteira']
