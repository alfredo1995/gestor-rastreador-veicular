/**
 * Os tipos de ordem de servico, e o que cada um faz com a COBRANCA.
 *
 * ─── Por que este arquivo passou a existir ────────────────────────────
 *
 * A vistoria de 27/08/2026 apontou: "tipo migracao de OS nao e reconhecido;
 * `tipo_servico` e texto livre, so 'instala' dispara ativacao. Migracao cairia
 * como manutencao e nao ativaria a placa."
 *
 * Ao medir, o quadro era ao mesmo tempo melhor e pior do que isso.
 *
 * MELHOR: `tipo_servico` ja NAO era texto livre na API — `createSchema` usa um
 * `z.enum` fechado desde antes. Livre era so a coluna (`VarChar(50)`) e a
 * deteccao, que procura o trecho "instala".
 *
 * PIOR: `migracao` nao estava no enum NEM no `select` da tela. Nao e que ela
 * caia como manutencao por descuido — **ela e impossivel de registrar**, e o
 * operador e empurrado para o rotulo errado por falta de opcao.
 *
 * E havia um terceiro caso que ninguem tinha olhado, com prejuizo maior:
 *
 * ─── A TROCA DE EQUIPAMENTO ESTAVA MATANDO A COBRANCA ─────────────────
 *
 * `device_assignments` nasce SEM `ativado_em` (vehicle-assembly.service.ts) e
 * nao herda o da montagem anterior. E `faturas-recorrentes` cobra por
 * `status = 'ativo' AND ativado_em IS NOT NULL` (invoices/mensalidade.ts).
 *
 * Entao, ao trocar o rastreador de uma placa que ja pagava:
 *
 *   1. a montagem antiga sai (`data_remocao`), levando o `ativado_em` junto;
 *   2. a nova entra `ativo`, com `ativado_em` NULO;
 *   3. a OS de `troca_equipamento` conclui — e nao contem "instala", entao
 *      nada ativa;
 *   4. a placa continua no ar, o cliente continua sendo atendido, **e some do
 *      faturamento**. Sem erro, sem alerta, sem linha no log.
 *
 * ─── Tres efeitos, e nao dois ─────────────────────────────────────────
 *
 * Foi isso que obrigou um catalogo em vez de acrescentar 'migra' na lista de
 * palavras: os tipos nao se dividem em "ativa" e "nao ativa".
 *
 *   NOVA   comeca a prestacao agora. A data de hoje vira o marco de que saem
 *          a primeira fatura pro rata (clausula 12.2) e a vigencia (13.1).
 *          Instalacao e migracao.
 *
 *   HERDA  a placa JA estava ativa; o equipamento e que mudou. A montagem nova
 *          recebe a data ORIGINAL. Marcar "hoje" reiniciaria a vigencia do
 *          contrato e faria o cliente pagar pro rata de novo por um servico
 *          que nunca parou — que e o defeito que a v6.8.14 ja avisava ao
 *          explicar por que a ativacao e idempotente.
 *
 *   NAO    manutencao, vistoria, suporte e retirada. Manutencao acontece em
 *          placa que ja fatura; retirada e o oposto de ativar.
 *
 * ─── Por que aqui, e nao no banco ─────────────────────────────────────
 *
 * Mesmo criterio de `checklist.catalogo.ts` e `precos.catalogo.ts`: o QUE
 * existe fica no codigo, o QUANTO custa fica no banco. Acrescentar um tipo nao
 * e configurar o sistema — e decidir se ele inicia, mantem ou encerra uma
 * cobranca, e isso exige codigo.
 */

export const EFEITO = {
  /** Comeca a prestacao. Grava a data de hoje como marco. */
  NOVA: 'nova',
  /** A placa ja estava ativa: a montagem nova recebe a data ORIGINAL. */
  HERDA: 'herda',
  /** Nao mexe na ativacao. */
  NAO: 'nao',
} as const

export type EfeitoNaAtivacao = (typeof EFEITO)[keyof typeof EFEITO]

export interface TipoDeServico {
  /** O valor gravado em `service_orders.tipo_servico`. */
  chave: string
  rotulo: string
  efeito: EfeitoNaAtivacao
  /**
   * Concluir exige a montagem feita (rastreador + chip + placa)?
   *
   * Verdadeiro exatamente onde o equipamento MUDA de lugar — e nao onde a
   * ativacao acontece. Sao coisas diferentes: a migracao pode ser so o
   * apontamento de um aparelho que ja esta no carro para a nossa plataforma,
   * sem ninguem ir a campo, e ainda assim inicia a cobranca.
   */
  exigeMontagem: boolean
}

/**
 * A lista. A ORDEM importa: e a ordem do `select` da tela, e instalacao vem
 * primeiro porque e o caso comum.
 */
export const TIPOS_DE_SERVICO: readonly TipoDeServico[] = [
  { chave: 'instalacao', rotulo: 'Instalação', efeito: EFEITO.NOVA, exigeMontagem: true },
  {
    // O cliente vem de outro rastreador. Comercialmente e o inicio da NOSSA
    // prestacao, e por isso ativa igual a uma instalacao — mesmo quando nao ha
    // visita: migrar pode ser so apontar para a nossa plataforma o aparelho que
    // ja esta no carro.
    chave: 'migracao', rotulo: 'Migração', efeito: EFEITO.NOVA, exigeMontagem: false,
  },
  {
    // Ver o bloco "A TROCA DE EQUIPAMENTO ESTAVA MATANDO A COBRANCA".
    chave: 'troca_equipamento', rotulo: 'Troca de equipamento', efeito: EFEITO.HERDA, exigeMontagem: true,
  },
  { chave: 'manutencao', rotulo: 'Manutenção', efeito: EFEITO.NAO, exigeMontagem: false },
  { chave: 'retirada', rotulo: 'Retirada', efeito: EFEITO.NAO, exigeMontagem: false },
  { chave: 'vistoria', rotulo: 'Vistoria', efeito: EFEITO.NAO, exigeMontagem: false },
  { chave: 'suporte_tecnico', rotulo: 'Suporte técnico', efeito: EFEITO.NAO, exigeMontagem: false },
]

/** As chaves, para o `z.enum` da rota. */
export const CHAVES_DE_TIPO = TIPOS_DE_SERVICO.map((t) => t.chave)

const POR_CHAVE = new Map(TIPOS_DE_SERVICO.map((t) => [t.chave, t]))

/**
 * Remove acento e caixa, para comparar texto que humano digitou.
 *
 * A faixa dos acentos vai por `\p{Diacritic}` (escapes), e nao pelos
 * caracteres combinantes escritos direto no arquivo. Escrito direto, o regex
 * fica com bytes que nao aparecem no editor — e este projeto ja teve TRES
 * guardas cegas por caractere invisivel (o byte 0x08) e uma por CRLF.
 */
function normalizar(texto: string): string {
  return texto.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase()
}

/**
 * Trechos que reconhecem um tipo quando o valor gravado NAO e uma chave.
 *
 * ─── Por que isto ainda existe, com a lista fechada na rota ───────────
 *
 * Porque a coluna e `VarChar(50)` e sempre foi. Ordem criada antes do enum,
 * importada, ou gravada por um caminho que nao passa pela rota pode ter
 * "Instalação inicial", "INSTALACAO" ou "instalacao/migracao" — e essas ordens
 * precisam continuar ativando. Trocar a busca por trecho por igualdade estrita
 * faria placas antigas pararem de ativar em silencio.
 *
 * A ORDEM da lista importa: `desinstala` precisa ser conferido antes de
 * `instala`, porque contem a palavra e significa o oposto. Por isso e um
 * array, e nao um objeto.
 */
const POR_TRECHO: ReadonlyArray<{ trecho: string; chave: string }> = [
  // Os opostos primeiro. Retirada e desinstalacao contem "instala".
  { trecho: 'desinstala', chave: 'retirada' },
  { trecho: 'retirada', chave: 'retirada' },
  { trecho: 'remocao', chave: 'retirada' },
  // Troca antes de instalacao: "troca de equipamento com instalacao" e troca.
  // Classifica-la como instalacao gravaria uma ativacao NOVA e reiniciaria a
  // vigencia do contrato — o erro mais caro dos dois.
  { trecho: 'troca', chave: 'troca_equipamento' },
  // Instalacao antes de migracao: "instalacao/migracao" cai no caso mais
  // rigoroso dos dois. Os efeitos na cobranca sao iguais (NOVA), mas a
  // instalacao EXIGE montagem para concluir e a migracao nao — e barrar de
  // mais e melhor que deixar passar uma placa sem equipamento montado.
  { trecho: 'instala', chave: 'instalacao' },
  { trecho: 'migra', chave: 'migracao' },
  { trecho: 'manuten', chave: 'manutencao' },
  { trecho: 'vistoria', chave: 'vistoria' },
  { trecho: 'suporte', chave: 'suporte_tecnico' },
]

/** O tipo de uma ordem, pela chave ou pelo texto que alguem gravou. */
export function tipoDaOrdem(tipoServico: string | null | undefined): TipoDeServico | null {
  const bruto = String(tipoServico ?? '').trim()
  if (!bruto) return null

  const exato = POR_CHAVE.get(bruto)
  if (exato) return exato

  const t = normalizar(bruto)
  for (const { trecho, chave } of POR_TRECHO) {
    if (t.includes(trecho)) return POR_CHAVE.get(chave) ?? null
  }
  return null
}

/** O efeito na ativacao. Tipo desconhecido nao mexe em cobranca. */
export function efeitoNaAtivacao(tipoServico: string | null | undefined): EfeitoNaAtivacao {
  return tipoDaOrdem(tipoServico)?.efeito ?? EFEITO.NAO
}

/**
 * Concluir esta ordem exige a montagem feita?
 *
 * Tipo desconhecido NAO exige: barrar a conclusao de uma ordem cujo tipo o
 * sistema nao entende deixaria o tecnico preso no cliente por causa de um
 * rotulo. O aviso certo para isso e a lista fechada da rota, na criacao.
 */
export function exigeMontagem(tipoServico: string | null | undefined): boolean {
  return tipoDaOrdem(tipoServico)?.exigeMontagem ?? false
}
