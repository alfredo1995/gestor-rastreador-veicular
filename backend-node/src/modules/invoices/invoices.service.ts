import { Prisma } from '@prisma/client'
import { prisma, sql, empty } from '../../config/database.js'
import { errors } from '../../core/response.js'
import { diasDeAtraso, hojeComoDia, diferencaEmDias, diaDaColunaDate } from '../../core/dates.js'
import { asaasConfigurado, emitirCobranca } from '../../services/billing/asaas-gateway.js'
import { logger } from '../../utils/logger.js'
import { parametros } from '../empresa/empresa.parametros.js'
import { reativarAposPagamento } from '../dunning/dunning.reativacao.js'
import { emitirNotaSeAutomatico } from '../cobrancas/nota-automatica.js'

const FILLABLE = [
  'client_id', 'valor', 'vencimento', 'provider',
  'cpf_cliente', 'telefone_cliente', 'recorrente', 'proximo_vencimento',
] as const
const UPDATABLE = [...FILLABLE, 'status'] as const

function pick<K extends string>(input: Record<string, unknown>, fields: readonly K[]): Record<K, unknown> {
  const out = {} as Record<K, unknown>
  for (const f of fields) if (f in input) out[f] = input[f]
  return out
}

function coerceTypes(data: Record<string, unknown>): void {
  if (data.client_id != null && typeof data.client_id !== 'bigint') data.client_id = BigInt(data.client_id as number | string)
  if (typeof data.vencimento === 'string') data.vencimento = new Date(data.vencimento)
  if (typeof data.proximo_vencimento === 'string') data.proximo_vencimento = new Date(data.proximo_vencimento)
  if ('recorrente' in data) {
    const r = data.recorrente
    data.recorrente = r === true || r === 1 || r === '1' ? 1 : 0
  }
}

export interface ListParams {
  tenantId: number
  page: number
  per_page: number
  search?: string
  status?: string
  client_id?: number
  vencimento_de?: string
  vencimento_ate?: string
}

/**
 * ATRASADO NAO E UM VALOR GRAVADO, E UMA DATA QUE PASSOU.
 *
 * A tela de Faturas tem o cartao "Atrasadas" desde sempre, e ele mostrava
 * ZERO — porque nada no sistema escreve `status = 'atrasado'`. Ao mesmo tempo
 * `GET /invoices/overdue` devolvia 26 faturas vencidas na base de producao,
 * calculando por data. Duas leituras da mesma pergunta, uma delas sempre
 * vazia, e o operador concluindo que nao ha inadimplencia nenhuma.
 *
 * Aqui o filtro passa a significar o mesmo que aquela rota. E `pendente`
 * passa a EXCLUIR as vencidas: sem isso a mesma fatura entraria nos dois
 * cartoes e a soma nao fecharia com o total, que e a primeira coisa que
 * alguem confere quando desconfia do numero.
 */
function filtroDeSituacao(status: string | undefined, hoje: Date) {
  if (!status) return empty
  if (status === 'atrasado') return sql`AND inv.status = 'pendente' AND inv.vencimento < ${hoje}`
  if (status === 'pendente') return sql`AND inv.status = 'pendente' AND inv.vencimento >= ${hoje}`
  return sql`AND inv.status = ${status}`
}

/**
 * O NOME DO CLIENTE SO PODE VIR DE UM CLIENTE DESTA EMPRESA.
 *
 * ─── O que aconteceu (10/09/2026, visto de novo em 11/09) ─────────────
 *
 * A Frota Segura (empresa 5) emitiu a fatura 4 para o cliente 1, que e da
 * empresa 62, digitando o id a mao numa tela que pedia o numero cru. A rota
 * foi fechada no mesmo dia (`exigirClienteDoTenant`), e a LISTAGEM continuou
 * resolvendo o nome por `LEFT JOIN clients c ON c.id = inv.client_id`, **sem
 * filtro de empresa** — entao a tela de uma empresa mostrava o nome e o
 * CPF/CNPJ de um cliente de outra.
 *
 * A linha antiga ainda existe, e a tela ficava dizendo duas coisas que se
 * contradizem: a lista exibia "CLIENTE DEMONSTRACAO PASSO A PASSO" e a emissao
 * respondia "Cliente nao encontrado" — porque a emissao SEMPRE conferiu a
 * empresa. Quem olha conclui que o sistema esta quebrado.
 *
 * ─── Por que a condicao vai no ON, e nunca no WHERE ───────────────────
 *
 * Num `LEFT JOIN`, condicao sobre a tabela da DIREITA colocada no `WHERE`
 * transforma o LEFT em INNER: as faturas SEM cliente (`client_id` nulo, que
 * existem) sumiriam da lista e dos contadores. No `ON`, o cliente alheio
 * simplesmente nao casa e o nome sai vazio — "nao sei" no lugar do dado de
 * outra empresa, que e a resposta certa.
 */
export async function list(p: ListParams) {
  const tid = BigInt(p.tenantId)
  const search = p.search ? `%${p.search}%` : null

  // UPPER dos dois lados: o PostgreSQL diferencia maiusculas no LIKE e o
  // MariaDB nao. Estas listagens montam SQL na mao, entao nao passam pelo
  // helper `contem` — e ficaram para tras quando a busca das outras telas foi
  // corrigida. Ver core/busca.ts.
  const filterSearch = search
    ? sql`AND (UPPER(c.nome) LIKE UPPER(${search}) OR c.cpf_cnpj LIKE ${search})`
    : empty
  const hoje = hojeComoDia()
  const filterStatus = filtroDeSituacao(p.status, hoje)
  const filterClient = p.client_id ? sql`AND inv.client_id = ${BigInt(p.client_id)}` : empty
  const filterDe = p.vencimento_de ? sql`AND inv.vencimento >= ${p.vencimento_de}` : empty
  const filterAte = p.vencimento_ate ? sql`AND inv.vencimento <= ${p.vencimento_ate}` : empty

  const totalRows = await prisma.$queryRaw<Array<{ total: bigint }>>`
    SELECT COUNT(*) AS total
    FROM invoices inv
    LEFT JOIN clients c ON c.id = inv.client_id AND c.tenant_id = inv.tenant_id
    WHERE inv.tenant_id = ${tid} ${filterSearch} ${filterStatus} ${filterClient} ${filterDe} ${filterAte}
  `
  const total = Number(totalRows[0]?.total ?? 0)

  const [items, counts] = await Promise.all([
    prisma.$queryRaw`
      SELECT inv.*, c.nome AS client_nome, c.cpf_cnpj AS client_cpf_cnpj
      FROM invoices inv
      LEFT JOIN clients c ON c.id = inv.client_id AND c.tenant_id = inv.tenant_id
      WHERE inv.tenant_id = ${tid} ${filterSearch} ${filterStatus} ${filterClient} ${filterDe} ${filterAte}
      ORDER BY inv.vencimento DESC
      LIMIT ${p.per_page} OFFSET ${(p.page - 1) * p.per_page}
    `,
    contarPorSituacao(p.tenantId, hoje),
  ])
  return { items, total, counts }
}

/**
 * Contadores dos cartoes de filtro, com `atrasado` calculado por DATA.
 *
 * `statusCounts` agrupa pela coluna `status`, e por isso devolvia
 * `atrasado: 0` para sempre. Uma consulta so, com CASE, evita quatro idas ao
 * banco e mantem os numeros coerentes entre si.
 */
async function contarPorSituacao(tenantId: number, hoje: Date) {
  const [linha] = await prisma.$queryRaw<Array<Record<string, bigint>>>`
    SELECT
      COUNT(*) AS todos,
      SUM(CASE WHEN status = 'pago' THEN 1 ELSE 0 END) AS pago,
      SUM(CASE WHEN status = 'cancelado' THEN 1 ELSE 0 END) AS cancelado,
      SUM(CASE WHEN status = 'pendente' AND vencimento <  ${hoje} THEN 1 ELSE 0 END) AS atrasado,
      SUM(CASE WHEN status = 'pendente' AND vencimento >= ${hoje} THEN 1 ELSE 0 END) AS pendente
    FROM invoices WHERE tenant_id = ${BigInt(tenantId)}
  `
  const n = (v: unknown) => Number(v ?? 0)
  return {
    todos: n(linha?.todos),
    pago: n(linha?.pago),
    cancelado: n(linha?.cancelado),
    atrasado: n(linha?.atrasado),
    pendente: n(linha?.pendente),
  }
}

export async function findOrFail(id: number, tenantId: number) {
  const inv = await prisma.invoices.findFirst({
    where: { id: BigInt(id), tenant_id: BigInt(tenantId) },
  })
  if (!inv) throw errors.notFound('Fatura não encontrada.')
  return inv
}

export async function show(id: number, tenantId: number) {
  const invoice = await findOrFail(id, tenantId)
  let client = null
  if (invoice.client_id) {
    client = await prisma.clients.findFirst({
      where: { id: invoice.client_id, tenant_id: BigInt(tenantId) },
      select: { id: true, nome: true, cpf_cnpj: true, telefone: true, email: true },
    })
  }
  const payments = await prisma.payments.findMany({
    where: { invoice_id: BigInt(id), tenant_id: BigInt(tenantId) },
  })
  return { ...invoice, client, payments }
}

export async function create(input: Record<string, unknown>, tenantId: number) {
  const data = pick(input, FILLABLE)
  coerceTypes(data)

  const invoice = await prisma.invoices.create({
    data: {
      tenant_id: BigInt(tenantId),
      status: 'pendente',
      ...data,
      client_id: data.client_id as bigint,
      valor: data.valor as number,
      created_at: new Date(),
      updated_at: new Date(),
    } as Prisma.invoicesUncheckedCreateInput,
  })

  const asaas = await tryAsaasCharge(invoice, tenantId)
  return asaas ? { ...invoice, asaas } : invoice
}

export async function update(id: number, tenantId: number, input: Record<string, unknown>) {
  await findOrFail(id, tenantId)
  const data = pick(input, UPDATABLE)
  coerceTypes(data)
  return prisma.invoices.update({
    where: { id: BigInt(id) },
    data: { ...data, updated_at: new Date() } as Prisma.invoicesUncheckedUpdateInput,
  })
}

/**
 * Baixa pelo botao "$" da tela de Faturas.
 *
 * Ate 17/09/2026 gravava so `status: 'pago'`: sem linha em `payments` (o
 * portal e o historico nao mostravam o pagamento), sem `data_pagamento` (a
 * receita ficava sem mes), sem reativar o cliente suspenso e sem a nota
 * automatica. A baixa da tela de Cobrancas ja fazia tudo isso — eram duas
 * portas para o mesmo ato, e uma delas fazia um quarto do trabalho.
 *
 * Continua sendo so do admin (ver `recusarBaixaForaDoAdmin`). Fatura ja paga
 * nao e baixada de novo: gravaria um segundo pagamento do mesmo dinheiro.
 */
export async function markAsPaid(id: number, tenantId: number) {
  const invoice = await findOrFail(id, tenantId)
  if (invoice.status === 'pago') {
    throw errors.unprocessable('Fatura já esta paga.')
  }
  if (invoice.status === 'cancelado') {
    throw errors.unprocessable('Fatura cancelada: reabra antes de dar baixa.')
  }

  const agora = new Date()
  const valor = Number(invoice.valor)
  const atualizada = await prisma.$transaction(async (tx) => {
    await tx.payments.create({
      data: {
        tenant_id: BigInt(tenantId),
        invoice_id: BigInt(id),
        valor,
        metodo: 'manual',
        status: 'confirmado',
        data_pagamento: agora,
        created_at: agora,
      },
    })
    return tx.invoices.update({
      where: { id: BigInt(id) },
      data: { status: 'pago', data_pagamento: agora, updated_at: agora },
    })
  })

  await reativarAposPagamento(BigInt(tenantId), BigInt(id))
  await emitirNotaSeAutomatico(BigInt(tenantId), BigInt(id), invoice.client_id ?? null, valor)
  return atualizada
}

/**
 * Cancelamento LOCAL da fatura.
 *
 * Recusa fatura PAGA: ate 17/09/2026 o `DELETE` cancelava uma fatura ja
 * quitada — a receita sumia do mes e o pagamento continuava pendurado nela —, e
 * essa rota esta aberta ao perfil financeiro, enquanto declarar pago e so do
 * admin. Desfazer uma baixa e ato de admin, pela tela de Cobrancas.
 *
 * Continua sendo so local: se houver cobranca no gateway, ela permanece
 * pagavel. Cancelar no gateway e `POST /cobrancas/:id/cancelar`.
 */
export async function softDelete(id: number, tenantId: number) {
  const invoice = await findOrFail(id, tenantId)
  if (invoice.status === 'pago') {
    throw errors.unprocessable('Fatura paga não pode ser cancelada. Desfaca a baixa primeiro.')
  }
  await prisma.invoices.update({
    where: { id: BigInt(id) },
    data: { status: 'cancelado', updated_at: new Date() },
  })
}

/**
 * Calcula multa + juros sobre fatura em atraso.
 *
 * Os percentuais e a carencia vem do Cadastro da Empresa. Ate 21/08/2026 os
 * padroes eram `?? 2` e `?? 1` escritos aqui dentro: a tela de Configuracoes
 * mostrava multa e juros em branco e a fatura saia com 2% e 1% assim mesmo.
 * Quem lesse a tela concluiria que nao havia encargo — e a empresa que fatura
 * de verdade estava exatamente nesse estado. Agora o padrao esta declarado no
 * catalogo, a tela mostra qual valor esta em uso, e este arquivo nao decide
 * regra de negocio sozinho.
 */
/**
 * Multa e juros de uma fatura vencida — a MESMA conta em toda tela.
 *
 * O portal do cliente tinha a formula dele: `juros% x dias`, sem carencia,
 * lendo `tenant_settings` direto. O painel usa `juros% x meses` com tolerancia.
 * Com 1% ao mes, o cliente via no portal TRINTA VEZES o juro que o painel
 * cobrava — e e o portal que ele usa para pagar (analise de 17/09/2026).
 */
export async function encargosDeAtraso(
  tenantId: number,
  valor: number,
  diasAtraso: number
): Promise<{ multa: number; juros: number; dias_cobraveis: number; multa_percent: number; juros_percent: number }> {
  const cfg = await parametros(tenantId, ['multa_atraso', 'juros_atraso', 'tolerancia_atraso_dias'])
  const multaPct = Number(cfg.multa_atraso)
  const jurosPct = Number(cfg.juros_atraso)
  const diasCobraveis = Math.max(0, diasAtraso - Number(cfg.tolerancia_atraso_dias))

  if (diasCobraveis <= 0) {
    return { multa: 0, juros: 0, dias_cobraveis: 0, multa_percent: multaPct, juros_percent: jurosPct }
  }
  return {
    multa: Math.round(valor * multaPct) / 100,
    juros: Math.round(valor * jurosPct * Math.ceil(diasCobraveis / 30)) / 100,
    dias_cobraveis: diasCobraveis,
    multa_percent: multaPct,
    juros_percent: jurosPct,
  }
}

export async function calculate(id: number, tenantId: number) {
  const invoice = await findOrFail(id, tenantId)
  // `vencimento` e coluna DATE. A conta anterior misturava meia-noite local
  // com o valor ancorado em UTC: o floor mascarava o desvio em fusos a oeste
  // de UTC, mas errava por um dia a leste. Comparar dias civis remove a
  // dependencia do fuso do servidor.
  const diasAtraso = invoice.vencimento ? diasDeAtraso(invoice.vencimento) : 0

  const cfg = await parametros(tenantId, [
    'multa_atraso', 'juros_atraso', 'tolerancia_atraso_dias',
    'desconto_pontualidade', 'desconto_pontualidade_dias',
  ])
  const multaPct = Number(cfg.multa_atraso)
  const jurosPct = Number(cfg.juros_atraso)
  const toleranciaDias = Number(cfg.tolerancia_atraso_dias)
  const valor = Number(invoice.valor)

  // Carencia: dias apos o vencimento em que ainda nao ha encargo. Empresa que
  // recebe por boleto costuma dar dois ou tres dias de folga para a
  // compensacao — cobrar multa de quem pagou no prazo e o cliente ligando.
  const diasCobraveis = Math.max(0, diasAtraso - toleranciaDias)

  let multa = 0
  let juros = 0
  if (diasCobraveis > 0) {
    multa = Math.round(valor * multaPct) / 100
    const meses = Math.ceil(diasCobraveis / 30)
    juros = Math.round(valor * jurosPct * meses) / 100
  }

  // DESCONTO POR PONTUALIDADE.
  //
  // `desconto_pontualidade` e `desconto_pontualidade_dias` estavam no cadastro
  // desde a v6.3.0 e ninguem os lia — a empresa configurava "5% para quem paga
  // 3 dias antes" e a fatura saia com o valor cheio. Cliente que pagou
  // adiantado esperando desconto e cliente que liga.
  //
  // So vale ANTES do vencimento, e nunca junto de multa: os dois nunca podem
  // acontecer na mesma fatura, porque `diasAtraso` positivo exclui um e
  // negativo exclui o outro.
  const descontoPct = Number(cfg.desconto_pontualidade ?? 0)
  const antecedenciaExigida = Number(cfg.desconto_pontualidade_dias ?? 0)

  // A antecedencia NAO sai de `-diasAtraso`: `diasDeAtraso` trava em zero para
  // vencimento futuro, entao a conta invertida dava sempre zero e o desconto
  // nunca era aplicado. Foi o teste que pegou; nada quebrava, e a fatura so
  // saia com o valor cheio.
  const diasDeAntecedencia = invoice.vencimento
    ? diferencaEmDias(hojeComoDia(), diaDaColunaDate(invoice.vencimento))
    : 0

  let desconto = 0
  if (descontoPct > 0 && diasAtraso === 0 && diasDeAntecedencia >= antecedenciaExigida) {
    desconto = Math.round(valor * descontoPct) / 100
  }

  const total = valor + multa + juros - desconto

  return {
    invoice_id: id,
    valor_original: valor,
    vencimento: invoice.vencimento,
    dias_atraso: diasAtraso,
    multa: Math.round(multa * 100) / 100,
    juros: Math.round(juros * 100) / 100,
    desconto: Math.round(desconto * 100) / 100,
    valor_total: Math.round(total * 100) / 100,
    dias_de_carencia: toleranciaDias,
    config: {
      multa_percent: multaPct, juros_percent: jurosPct, juros_tipo: 'mensal',
      tolerancia_dias: toleranciaDias,
      desconto_percent: descontoPct, desconto_antecedencia_dias: antecedenciaExigida,
    },
  }
}

export async function overdue(tenantId: number) {
  // A aritmetica de data saiu do SQL: `DATEDIFF(CURDATE(), ...)` e `CURDATE()`
  // sao exclusivos do MySQL, e o corte em CURDATE() usa o fuso do BANCO, que
  // nao e necessariamente o da operacao. Calculando aqui, o resultado e o
  // mesmo nos dois bancos e usa a mesma regra de dia civil do resto do sistema
  // (core/dates.ts), ja coberta por teste.
  const hoje = hojeComoDia()

  const linhas = await prisma.$queryRaw<Array<Record<string, unknown> & { vencimento: Date | null }>>`
    SELECT inv.*, c.nome AS client_nome, c.telefone AS client_telefone
    FROM invoices inv
    LEFT JOIN clients c ON c.id = inv.client_id AND c.tenant_id = inv.tenant_id
    WHERE inv.tenant_id = ${BigInt(tenantId)}
      AND inv.status = 'pendente'
      AND inv.vencimento < ${hoje}
    ORDER BY inv.vencimento ASC
  `

  return linhas.map((inv) => ({
    ...inv,
    dias_atraso: inv.vencimento ? diasDeAtraso(inv.vencimento, hoje) : 0,
  }))
}

/**
 * Tenta gerar cobranca Asaas se o tenant tem integracao ativa.
 * Falha silenciosamente para nao bloquear criacao da fatura.
 *
 * A emissao em si vive no gate (`services/billing/asaas-gateway.ts`), que e
 * o mesmo caminho usado pela rota manual e pela reconciliacao — antes cada
 * ponto montava a chamada por conta propria e so um deles resolvia o
 * cadastro do cliente no gateway.
 */
async function tryAsaasCharge(
  invoice: { id: bigint; client_id: bigint | null },
  tenantId: number
) {
  try {
    if (!(await asaasConfigurado(BigInt(tenantId)))) return null
    if (!invoice.client_id) return null

    const r = await emitirCobranca(BigInt(tenantId), invoice.id)
    if (!r.success) {
      // Fatura criada sem cobranca nao pode passar em silencio: era assim
      // que o defeito do `customer` errado ficava invisivel. O erro volta no
      // corpo da resposta e vai para o log.
      logger.warn({ invoice_id: String(invoice.id), motivo: r.error }, 'cobranca Asaas nao emitida')
      return { error: r.error ?? 'falha ao emitir cobranca' }
    }
    return {
      charge_id: r.charge_id,
      status: r.status,
      bankSlipUrl: r.link_boleto,
      invoiceUrl: r.link_pagamento,
    }
  } catch (err) {
    logger.warn({ err }, 'Asaas charge failed - nao bloqueia criacao da fatura')
    return { error: err instanceof Error ? err.message : 'asaas error' }
  }
}
