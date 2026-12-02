/**
 * Ativacao comercial da montagem — a Ruptura 1 da vistoria de 26/08/2026.
 *
 * ─── O que estava quebrado ────────────────────────────────────────────
 *
 * `concluir()` gravava `status='concluida'`, avisava o cliente e disparava o
 * NPS. E terminava. Nao mexia na montagem, nao gerava contrato e nao iniciava
 * cobranca. O tecnico instalava, a OS fechava, e do ponto de vista do ERP nada
 * tinha comecado — a placa seguia sem data de inicio de servico.
 *
 * ─── Por que a instalacao, e nao a assinatura ─────────────────────────
 *
 * Nao foi escolha minha: esta escrito no contrato que o cliente assina.
 *
 *   6.2   "A prestacao dos servicos tem inicio com a instalacao e ativacao
 *          do EQUIPAMENTO"
 *   12.2  "A primeira mensalidade sera calculada pro rata die a contar da
 *          DATA DE ATIVACAO"
 *   13.1  "O contrato vigorara pelo prazo indicado, contado da ativacao"
 *
 * A assinatura e documento pre-requisito, nao gatilho de cobranca — e por isso
 * a "Ruptura 2" (assinar nao inicia cobranca) nao se fecha ligando assinatura
 * a fatura: fecha-se aqui, porque quem inicia e a ativacao. Cliente que assina
 * hoje e instala daqui a duas semanas paga a partir da instalacao, e e isso
 * que ele leu antes de assinar.
 *
 * ─── Por que nao lanca ────────────────────────────────────────────────
 *
 * Mesma regra do gancho de NPS: a OS FOI concluida e o tecnico ja foi embora.
 * Deixar a ativacao derrubar a conclusao trocaria um problema pequeno (placa
 * sem data de ativacao, que se corrige na tela) por um grande (OS aberta para
 * sempre, tecnico parado no cliente).
 */

import { prisma } from '../../config/database.js'
import { errors } from '../../core/response.js'
import { diaDaColunaDate, formatarDia } from '../../core/dates.js'
import { logger } from '../../utils/logger.js'
import { EFEITO, efeitoNaAtivacao, type EfeitoNaAtivacao } from './tipo-de-servico.catalogo.js'
import { comissionarAtivacao } from './comissao-da-ativacao.js'

/**
 * O efeito de cada tipo na ativacao vive em `tipo-de-servico.catalogo.ts`.
 *
 * Ate 27/08/2026 a decisao era uma lista de palavras aqui dentro
 * (`PALAVRAS_DE_INSTALACAO = ['instala']`), e o comentario dizia que migracao
 * ficava de fora "de proposito". A vistoria mostrou que nao devia: migrar um
 * cliente de outro rastreador E o inicio da nossa prestacao, e a clausula 12.2
 * conta a primeira mensalidade da ativacao.
 *
 * E ao medir apareceu um caso pior, que a lista de palavras nao tinha como
 * expressar: a TROCA DE EQUIPAMENTO precisa **herdar** a data original, e nao
 * gravar uma nova. Sao tres efeitos, e nao dois — dai o catalogo.
 */

export interface ResultadoDaAtivacao {
  status: string
  detalhe: string
  /**
   * O que aconteceu com a comissao do vendedor.
   *
   * Vem junto porque quem ativa e quem comissiona (v6.8.26): a mesma clausula
   * 12.2 que manda faturar da ativacao e a que define quando a venda passa a
   * valer. Devolver na resposta permite a tela DIZER "ativada, mas sem
   * vendedor na ordem" em vez de deixar o vendedor descobrir no fim do mes.
   */
  comissao?: { status: string; detalhe: string; valor?: number }
}

/**
 * Marca como comercialmente ativa a montagem do veiculo desta OS.
 *
 * Idempotente: montagem que ja tem `ativado_em` nao e tocada. Concluir a mesma
 * OS duas vezes, ou fazer uma manutencao depois, nao pode mover a data que a
 * primeira fatura e a vigencia do contrato usam como marco.
 *
 * `agora` e injetavel porque a data gravada aqui vira dinheiro na fatura
 * seguinte, e teste que depende do relogio do momento ja falhou neste projeto.
 */
/**
 * A data que vai ser gravada — e aqui mora a diferenca entre os dois efeitos
 * que ativam.
 *
 * NOVA  grava hoje: a prestacao comeca agora.
 * HERDA busca a data ORIGINAL da placa. Gravar "hoje" numa troca reiniciaria a
 *       vigencia do contrato (clausula 13.1) e cobraria pro rata de novo
 *       (12.2) de um cliente cujo servico nunca parou.
 *
 * Devolve null quando HERDA nao encontra ativacao anterior — e ai quem chama
 * recusa, em vez de inventar data.
 */
async function dataDeAtivacao(
  efeito: EfeitoNaAtivacao,
  tenantId: bigint,
  vehicleId: bigint,
  agora: Date,
  informada: Date | null | undefined
): Promise<Date | null> {
  if (efeito !== EFEITO.HERDA) return informada ?? agora
  return primeiraAtivacaoDoVeiculo(tenantId, vehicleId)
}

/**
 * Meia-noite UTC do dia `AAAA-MM-DD` informado.
 *
 * UTC e nao local porque este projeto tem tres relogios (VPS em Berlim,
 * processo em Sao Paulo, colunas naive em UTC) e `invoices/mensalidade.ts` le
 * `ativado_em` pelos componentes UTC para contar os dias do pro rata. Montar a
 * data em hora local faria "19/09" virar 18/09 la dentro — um dia a menos de
 * mensalidade, em silencio, por causa do fuso.
 */
export function diaInformadoComoData(dia: string): Date {
  const [ano = 0, mes = 1, d = 1] = dia.split('-').map(Number)
  return new Date(Date.UTC(ano, mes - 1, d))
}

/**
 * A ordem pode receber uma data de ativacao informada? E qual o estrago se
 * puder.
 *
 * ─── Por que esta conferencia existe ─────────────────────────────────
 *
 * Ate 28/09/2026 a data de ativacao era sempre `new Date()`: a placa comecava
 * a valer no instante em que alguem clicou "Concluir". Isso torna impossivel
 * RECEBER uma base que ja existia — foi o que apareceu ao trazer a primeira
 * empresa migrada (DRIVE, 28/09): dois carros instalados em 19/09, cadastro
 * importado da plataforma nove dias depois, e a clausula 12.2 manda cobrar
 * "pro rata die a contar da data de ativacao". Concluir a OS hoje cobraria a
 * partir de hoje e a empresa perderia nove dias em cada placa.
 *
 * ─── Por que RECUSA em vez de ignorar ────────────────────────────────
 *
 * Nos tres casos abaixo a pessoa acredita estar decidindo quando a cobranca
 * comeca. Aceitar a data e nao usa-la seria mais uma "configuracao que nao faz
 * nada": a tela confirma, o banco guarda outra coisa, e a diferenca so aparece
 * na fatura do mes seguinte — quando ja virou dinheiro.
 *
 * ─── Por que a conferencia roda ANTES de concluir ────────────────────
 *
 * Recusar depois do `updateMany` deixaria a OS concluida e a placa sem
 * ativacao, que e exatamente o estado que esta versao existe para acabar.
 */
/**
 * So faz sentido datar a ativacao de uma ordem que INICIA a prestacao.
 *
 * Os dois casos recusados aqui enganam de formas diferentes: na troca de
 * equipamento a data informada seria descartada em favor da original (e quem
 * digitou acharia que mudou o inicio da cobranca); nos tipos que nao ativam
 * ela nao teria onde ser gravada.
 */
function exigirTipoQueIniciaCobranca(tipoServico: string | null): void {
  const efeito = efeitoNaAtivacao(tipoServico)
  if (efeito === EFEITO.HERDA) {
    throw errors.unprocessable(
      'Troca de equipamento herda a data original da placa: informar outra reiniciaria a vigencia do contrato.'
    )
  }
  if (efeito !== EFEITO.NOVA) {
    throw errors.unprocessable(
      `Ordem do tipo "${tipoServico ?? '-'}" não inicia cobrança, entao não tem data de ativação.`
    )
  }
}

export async function conferirAtivacaoInformada(p: {
  tenantId: bigint
  ordem: { id: bigint; tipo_servico: string | null; vehicle_id: bigint | null }
  dia: string
  perfil: string | null | undefined
  hoje: Date
}): Promise<void> {
  // A data vira dinheiro, e o instalador conclui em campo, no dia. Quem
  // recebe uma base antiga e a GESTAO — e e ela que responde pelo numero.
  if (p.perfil !== 'admin' && p.perfil !== 'supervisor') {
    throw errors.forbidden('A data de ativação e informada pela gestao, não no atendimento em campo.')
  }

  const informada = diaInformadoComoData(p.dia)

  if (informada.getTime() > p.hoje.getTime()) {
    // Ativar no futuro nasceria faturando um servico que ainda nao comecou, e
    // a regua de cobranca trataria a fatura como vencida antes de existir.
    throw errors.unprocessable('A data de ativação não pode ser futura.')
  }

  exigirTipoQueIniciaCobranca(p.ordem.tipo_servico)
  if (!p.ordem.vehicle_id) {
    throw errors.unprocessable('Ordem sem veículo não tem o que ativar.')
  }

  // A montagem e quem sabe QUANDO o equipamento foi para o carro. Cobrar de
  // antes disso seria faturar servico que nao estava prestado — e na empresa
  // que motivou esta versao o `data_instalacao` veio da propria plataforma de
  // rastreamento, entao a data certa ja estava no sistema.
  const montagem = await montagemAtivaDoVeiculo(p.tenantId, p.ordem.vehicle_id, p.ordem.id)
  const instalada = montagem?.data_instalacao
  if (instalada && informada.getTime() < diaDaColunaDate(instalada).getTime()) {
    throw errors.unprocessable(
      `A ativação não pode ser anterior a instalação do equipamento (${formatarDia(instalada)}).`
    )
  }
}

/**
 * Grava a ativacao e devolve o desfecho.
 *
 * Separada de `ativarPelaConclusaoDaOs` porque aquela ja estava no teto de
 * tamanho e porque as duas fazem coisas diferentes: la em cima estao as razoes
 * para NAO ativar, aqui esta o ato de ativar.
 */
async function gravarAtivacao(p: {
  tenantId: bigint
  efeito: EfeitoNaAtivacao
  agora: Date
  /** Dia escolhido por quem concluiu. Nulo = hoje, que e o caso comum. */
  informada: Date | null | undefined
  osId: bigint
  vehicleId: bigint
  montagemId: bigint
}): Promise<ResultadoDaAtivacao> {
  const desde = await dataDeAtivacao(p.efeito, p.tenantId, p.vehicleId, p.agora, p.informada)
  if (!desde) {
    // Troca numa placa que NUNCA foi ativada — o caso das 57 montagens que a
    // v6.8.14 deixou sem data de proposito. Inventar uma aqui seria escolher no
    // escuro quanto o cliente paga, que e o que aquela versao recusou fazer.
    return {
      status: 'sem_ativacao_anterior',
      detalhe: 'troca em placa que nunca foi ativada: a data nao e inventada',
    }
  }

  // `ativado_em` pode ser uma data antiga; `updated_at` nunca. Um diz desde
  // quando o CLIENTE paga, o outro quando esta linha foi escrita — retroagir
  // o segundo apagaria o rastro de que a mudanca aconteceu hoje.
  await prisma.device_assignments.update({
    where: { id: p.montagemId },
    data: { ativado_em: desde, updated_at: p.agora },
  })

  // Depois de a data estar gravada, e nunca antes: comissao sobre uma ativacao
  // que nao chegou a ser gravada seria comissao sobre nada. Nao lanca — ver o
  // cabecalho de comissao-da-ativacao.ts.
  const comissao = await comissionarAtivacao({
    tenantId: p.tenantId,
    efeito: p.efeito,
    osId: p.osId,
    vehicleId: p.vehicleId,
    montagemId: p.montagemId,
    agora: p.agora,
  })

  logger.info(
    {
      evento: 'ativacao_comercial',
      tenant_id: String(p.tenantId),
      os_id: String(p.osId),
      montagem_id: String(p.montagemId),
      vehicle_id: String(p.vehicleId),
      herdada: p.efeito === EFEITO.HERDA,
      comissao: comissao.status,
    },
    'montagem ativada comercialmente pela conclusao da OS'
  )
  return {
    status: p.efeito === EFEITO.HERDA ? 'ativacao_herdada' : 'ativada',
    detalhe: `montagem ${p.montagemId} ativa desde ${desde.toISOString().slice(0, 10)}`,
    comissao: { status: comissao.status, detalhe: comissao.detalhe, valor: comissao.valor },
  }
}

export async function ativarPelaConclusaoDaOs(
  tenantId: bigint,
  ordem: { id: bigint; tipo_servico: string | null; vehicle_id: bigint | null },
  agora: Date = new Date(),
  /**
   * Dia informado por quem concluiu (ver `conferirAtivacaoInformada`). Ausente
   * e o caso comum — instalacao feita hoje, concluida hoje.
   *
   * Sem valor padrao de proposito: default de parametro conta no teto de
   * complexidade do lint, e a ausencia ja significa "hoje" la dentro.
   */
  informada?: Date | null
): Promise<ResultadoDaAtivacao> {
  try {
    const efeito = efeitoNaAtivacao(ordem.tipo_servico)
    if (efeito === EFEITO.NAO) {
      return { status: 'nao_ativa', detalhe: `tipo "${ordem.tipo_servico ?? '-'}" nao ativa` }
    }
    if (!ordem.vehicle_id) {
      return { status: 'os_sem_veiculo', detalhe: 'OS sem veiculo vinculado' }
    }

    const montagem = await montagemAtivaDoVeiculo(tenantId, ordem.vehicle_id, ordem.id)
    if (!montagem) {
      // Acontece de verdade: OS de instalacao concluida antes de alguem montar
      // o conjunto na tela Montar Veiculo. Nao e erro do tecnico, e ordem de
      // trabalho — por isso e aviso, e nao falha.
      logger.warn(
        { evento: 'ativacao_sem_montagem', tenant_id: String(tenantId), os_id: String(ordem.id) },
        'OS de instalacao concluida sem montagem ativa para o veiculo'
      )
      return { status: 'sem_montagem', detalhe: 'nenhuma montagem ativa para o veiculo desta OS' }
    }

    if (montagem.ativado_em) {
      return {
        status: 'ja_ativada',
        detalhe: `montagem ${montagem.id} ativa desde ${montagem.ativado_em.toISOString().slice(0, 10)}`,
      }
    }

    return gravarAtivacao({
      tenantId, efeito, agora, informada,
      osId: ordem.id, vehicleId: ordem.vehicle_id, montagemId: montagem.id,
    })
  } catch (e: unknown) {
    const err = e as { message?: string }
    logger.error(
      { evento: 'ativacao_comercial_falhou', os_id: String(ordem.id), erro: err.message ?? '-' },
      'falha ao ativar montagem na conclusao da OS'
    )
    return { status: 'ativacao_falha', detalhe: err.message ?? 'erro desconhecido' }
  }
}

/**
 * A montagem desta ordem — e so entao a do veiculo.
 *
 * ─── Por que duas perguntas, e nesta ordem ───────────────────────────
 *
 * Ate 26/08/2026 havia so a segunda, e o proprio codigo registrava o motivo:
 * "a OS e a montagem NAO SE CONHECEM — nao ha coluna ligando as duas, e a
 * ativacao adivinha o vinculo pelo `vehicle_id`". A coluna existe agora, e a
 * pergunta certa passou a ser possivel.
 *
 * Adivinhar pelo veiculo erra em dois casos reais:
 *
 *   - TROCA DE RASTREADOR. O veiculo acumula montagens; a antiga fica com
 *     `data_remocao`, mas se alguem esquecer de remove-la sao duas ativas e
 *     "a mais recente" e um desempate arbitrario.
 *   - SEGUNDA ORDEM NO MESMO VEICULO. Uma manutencao meses depois encontraria
 *     a montagem da instalacao — que ja tem `ativado_em` e por isso nao seria
 *     tocada. Funciona por sorte, e nao por desenho.
 *
 * A busca pelo veiculo CONTINUA como segunda tentativa, e nao e legado
 * inutil: as 403 montagens de producao nasceram da sincronizacao, sem ordem
 * nenhuma, e uma ordem aberta hoje para uma delas nao teria vinculo. Remover o
 * fallback faria essas placas deixarem de ativar.
 */
async function montagemAtivaDoVeiculo(
  tenantId: bigint,
  vehicleId: bigint,
  ordemId: bigint
): Promise<{ id: bigint; ativado_em: Date | null; data_instalacao: Date | null } | null> {
  const daOrdem = await prisma.device_assignments.findFirst({
    where: { tenant_id: tenantId, service_order_id: ordemId, status: 'ativo' },
    select: { id: true, ativado_em: true, data_instalacao: true },
    orderBy: { id: 'desc' },
  })
  if (daOrdem) return daOrdem

  return prisma.device_assignments.findFirst({
    where: { tenant_id: tenantId, vehicle_id: vehicleId, status: 'ativo' },
    select: { id: true, ativado_em: true, data_instalacao: true },
    orderBy: { id: 'desc' },
  })
}

/**
 * A PRIMEIRA data em que esta placa foi comercialmente ativada.
 *
 * ─── Por que a primeira, e nao a mais recente ─────────────────────────
 * A clausula 13.1 conta a vigencia "da ativacao". A prestacao comecou uma vez
 * so; trocar o rastreador nao recomeca contrato nenhum. Com `desc`, cada troca
 * empurraria a data para frente e a vigencia nunca venceria — e uma placa com
 * tres trocas em cinco anos ficaria com o contrato contando de ontem.
 *
 * Olha TODAS as montagens do veiculo, inclusive as ja removidas: e justamente
 * na removida que a data original ficou depois da troca.
 */
async function primeiraAtivacaoDoVeiculo(
  tenantId: bigint,
  vehicleId: bigint
): Promise<Date | null> {
  const anterior = await prisma.device_assignments.findFirst({
    where: { tenant_id: tenantId, vehicle_id: vehicleId, ativado_em: { not: null } },
    select: { ativado_em: true },
    orderBy: { ativado_em: 'asc' },
  })
  return anterior?.ativado_em ?? null
}
