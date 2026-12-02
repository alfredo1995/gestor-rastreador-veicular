/**
 * O plano de UMA placa — a primeira etapa do fluxo, que nunca existiu.
 *
 * ─── O que estava faltando ────────────────────────────────────────────
 *
 * A etapa 1 do fluxo operacional e "cliente e venda: entrada do cliente e
 * ESCOLHA DO PLANO". Cadastrar cliente sempre funcionou. Escolher o plano,
 * nao: `plan_vehicle` existe desde a v6.2, tinha ZERO linhas em producao, e a
 * unica linha de codigo que a citava era uma consulta do painel — nenhuma
 * escrevia nela. Havia nove planos cadastrados e nenhuma forma de atribuir um.
 *
 * Na pratica o preco morava em `clients.valor_mensal`: um numero por CLIENTE,
 * digitado a mao, sem relacao com quantas placas estao no ar nem com qual
 * plano cada uma tem. Foi assim que cinco clientes ficaram marcados como
 * anuais por engano — valor identico de ~R$ 280 para frotas de 1 a 12
 * veiculos, que e a cara de campo preenchido por padrao, e nao de preco
 * negociado.
 *
 * ─── Por que na tela do VEICULO, e nao numa tela nova ─────────────────
 *
 * O plano e por placa. Quem vai atribui-lo esta olhando a placa: acabou de
 * cadastrar o veiculo, ou esta conferindo a frota do cliente. Uma tela
 * separada de "planos por veiculo" obrigaria a procurar a mesma placa de novo,
 * noutro lugar — e o campo ficaria em branco, como `plan_vehicle` ficou.
 *
 * ─── Por que exige cliente ────────────────────────────────────────────
 *
 * `plan_vehicle.client_id` e NOT NULL, e nao por acidente: um plano e um preco
 * acordado com ALGUEM. Placa sem dono nao tem com quem acordar preco, e
 * gravar o vinculo com um cliente adivinhado poria dinheiro no nome errado.
 */

import { prisma } from '../../config/database.js'
import { errors } from '../../core/response.js'

export interface PlanoDaPlaca {
  plan_id: number
  plano_nome: string
  plano_valor: number
  vendedor_id: number | null
}

export async function planoDaPlaca(
  tenantId: number, vehicleId: number
): Promise<PlanoDaPlaca | null> {
  const linhas = await prisma.$queryRaw<Array<{
    plan_id: bigint; plano_nome: string; plano_valor: unknown; vendedor_id: bigint | null
  }>>`
    SELECT pv.plan_id, pv.vendedor_id, p.nome AS plano_nome, p.valor AS plano_valor
      FROM plan_vehicle pv
      JOIN plans p ON p.id = pv.plan_id AND p.tenant_id = pv.tenant_id
     WHERE pv.tenant_id = ${BigInt(tenantId)} AND pv.vehicle_id = ${BigInt(vehicleId)}
     LIMIT 1
  `
  const l = linhas[0]
  if (!l) return null
  return {
    plan_id: Number(l.plan_id),
    plano_nome: l.plano_nome,
    plano_valor: Number(l.plano_valor ?? 0),
    vendedor_id: l.vendedor_id === null ? null : Number(l.vendedor_id),
  }
}

export interface DefinirPlano {
  tenantId: number
  vehicleId: number
  /** `null` remove o plano da placa. */
  planId: number | null
  vendedorId?: number | null
}

/**
 * Atribui (ou remove) o plano de uma placa.
 *
 * Idempotente: chamar duas vezes com o mesmo plano deixa uma linha so — o
 * indice unico `uq_plan_vehicle_placa` garante isso no banco, e aqui a
 * atualizacao em vez de insercao garante que o `created_at` original (quando a
 * venda aconteceu) nao seja reescrito a cada edicao do cadastro do veiculo.
 */
export async function definirPlanoDaPlaca(input: DefinirPlano): Promise<void> {
  const tid = BigInt(input.tenantId)
  const vid = BigInt(input.vehicleId)

  const existente = await prisma.plan_vehicle.findFirst({
    where: { tenant_id: tid, vehicle_id: vid },
    select: { id: true },
  })

  if (input.planId === null) {
    if (existente) await prisma.plan_vehicle.delete({ where: { id: existente.id } })
    return
  }

  const { clientId } = await conferir(tid, vid, BigInt(input.planId))

  const vendedor = input.vendedorId == null ? null : BigInt(input.vendedorId)
  if (existente) {
    await prisma.plan_vehicle.update({
      where: { id: existente.id },
      data: {
        plan_id: BigInt(input.planId), client_id: clientId,
        vendedor_id: vendedor, updated_at: new Date(),
      },
    })
    return
  }

  await prisma.plan_vehicle.create({
    data: {
      tenant_id: tid, vehicle_id: vid, plan_id: BigInt(input.planId),
      client_id: clientId, vendedor_id: vendedor,
      created_at: new Date(), updated_at: new Date(),
    },
  })
}

/**
 * Confere que a placa e o plano sao MESMO desta empresa, e devolve o dono.
 *
 * Os dois ids chegam no corpo da requisicao. Sem esta checagem, uma empresa
 * poria plano proprio na placa de outra: `plan_vehicle` seria gravada com o
 * `tenant_id` de quem chamou e o `vehicle_id` da vitima, e a fatura da vitima
 * passaria a somar um preco que ela nunca acordou. E o mesmo cuidado que
 * `vehicle-assembly` ja tomava — ver `exigirDoTenant` la.
 */
async function conferir(tid: bigint, vid: bigint, planId: bigint): Promise<{ clientId: bigint }> {
  const [veiculo, plano] = await Promise.all([
    prisma.vehicles.findFirst({ where: { id: vid, tenant_id: tid }, select: { client_id: true } }),
    prisma.plans.findFirst({ where: { id: planId, tenant_id: tid }, select: { id: true } }),
  ])

  if (!veiculo) throw errors.notFound('Veículo não encontrado.')
  if (!plano) throw errors.notFound('Plano não encontrado.')
  if (!veiculo.client_id) {
    throw errors.unprocessable(
      'Vincule o veículo a um cliente antes de escolher o plano. ' +
      'O plano e o preco acordado com alguem, e a fatura sai desse acordo.'
    )
  }
  return { clientId: veiculo.client_id }
}

/**
 * Teto de placas por chamada.
 *
 * A frota inteira da maior empresa hoje sao 403 placas, e o caso de uso e
 * justamente "atribuir para todas de uma vez". O teto existe para o corpo da
 * requisicao ter um limite — nao para atrapalhar o uso real.
 */
export const MAXIMO_POR_LOTE = 1000

export interface PlanoEmLote {
  tenantId: number
  planId: number
  vehicleIds: number[]
  /** Trocar o plano de quem JA tem. Padrao: nao. */
  substituir?: boolean
}

export interface ResultadoDoLote {
  /** Placas que nao tinham plano e passaram a ter. */
  atribuidas: number
  /** Placas que ja tinham plano e foram TROCADAS (so com `substituir`). */
  substituidas: number
  /** Placas que ja tinham plano e foram deixadas como estavam. */
  ja_tinham: number
  /** Placas sem cliente: nao ha de quem cobrar. */
  sem_cliente: number
  /** Ids que nao existem nesta empresa. */
  nao_encontradas: number
  /** Mensalidade somada do que este lote passou a cobrar. */
  mensal_atribuido: number
}

/**
 * Atribui um plano a VARIAS placas de uma vez.
 *
 * ─── Por que isto precisou existir ───────────────────────────────────
 *
 * Medido em 28/08/2026: 403 veiculos ativos, ZERO com plano, e so 10 dos 103
 * clientes com placa ativa tem valor mensal. A vistoria chama isso de "o maior
 * buraco de receita do sistema".
 *
 * O preco por placa ja funcionava — uma placa por vez, pela tela de Veiculos.
 * Preencher a frota assim sao 403 aberturas de formulario, e uma tarefa desse
 * tamanho nao e feita: fica para depois, e o faturamento continua saindo do
 * cadastro do cliente. **O que faltava nao era a regra, era conseguir aplica-la.**
 *
 * ─── NAO sobrescreve por padrao ──────────────────────────────────────
 *
 * Placa que ja tem plano e cliente que ja tem preco acordado. Trocar em massa
 * por descuido reprecifica quem ja esta sendo faturado, e o erro so aparece na
 * fatura seguinte — o pior lugar para descobrir. Trocar exige `substituir`
 * explicito, e a resposta diz quantas mudaram.
 *
 * ─── Placa sem cliente nao derruba o lote ────────────────────────────
 *
 * `definirPlanoDaPlaca` recusa placa sem dono com 422, e esta certo: plano e
 * preco acordado com alguem. Mas em LOTE isso faria 10 placas orfas (medido)
 * impedirem as outras 393. Elas sao contadas e devolvidas separadamente, com o
 * motivo — a operacao segue, e quem chamou sabe exatamente o que ficou de fora
 * e por que.
 *
 * ─── Tudo ou nada ────────────────────────────────────────────────────
 *
 * A escrita acontece numa transacao. Falhar no meio deixaria parte da frota
 * precificada e parte nao, e a diferenca so apareceria no fechamento do mes.
 */
/**
 * Separa as placas pedidas em: as que ganham plano, as que ja tem, e as que
 * nao podem receber por nao ter dono.
 *
 * Extraida de `aplicarPlanoEmLote` para caber no teto de tamanho do lint — e
 * ficou melhor: aqui esta a CLASSIFICACAO, la ficou a escrita.
 */
async function separarPlacas(tid: bigint, pedidos: bigint[]) {
  const veiculos = await prisma.vehicles.findMany({
    where: { id: { in: pedidos }, tenant_id: tid },
    select: { id: true, client_id: true },
  })
  const jaComPlano = new Set(
    (await prisma.plan_vehicle.findMany({
      where: { tenant_id: tid, vehicle_id: { in: veiculos.map((v) => v.id) } },
      select: { vehicle_id: true },
    })).map((l) => String(l.vehicle_id))
  )
  return {
    veiculos,
    novas: veiculos.filter((v) => v.client_id && !jaComPlano.has(String(v.id))),
    trocar: veiculos.filter((v) => v.client_id && jaComPlano.has(String(v.id))),
    semCliente: veiculos.filter((v) => !v.client_id).length,
  }
}

export async function aplicarPlanoEmLote(input: PlanoEmLote): Promise<ResultadoDoLote> {
  const tid = BigInt(input.tenantId)
  const pedidos = [...new Set(input.vehicleIds.map((v) => BigInt(v)))]

  if (pedidos.length > MAXIMO_POR_LOTE) {
    throw errors.unprocessable(`No máximo ${MAXIMO_POR_LOTE} placas por vez.`)
  }

  // O plano primeiro, e fora da transacao: se ele nao e desta empresa, nada
  // deve ser tocado — e a mensagem e a mesma de plano inexistente.
  const plano = await prisma.plans.findFirst({
    where: { id: BigInt(input.planId), tenant_id: tid },
    select: { id: true, valor: true },
  })
  if (!plano) throw errors.notFound('Plano não encontrado.')

  const { veiculos, novas, trocar, semCliente } = await separarPlacas(tid, pedidos)

  const agora = new Date()
  await prisma.$transaction(async (tx) => {
    if (novas.length) {
      await tx.plan_vehicle.createMany({
        data: novas.map((v) => ({
          tenant_id: tid, vehicle_id: v.id, plan_id: plano.id,
          client_id: v.client_id as bigint, created_at: agora, updated_at: agora,
        })),
      })
    }
    if (input.substituir && trocar.length) {
      // `created_at` NAO e reescrito: ele marca quando a venda daquela placa
      // aconteceu, e trocar o plano nao muda essa data.
      await tx.plan_vehicle.updateMany({
        where: { tenant_id: tid, vehicle_id: { in: trocar.map((v) => v.id) } },
        data: { plan_id: plano.id, updated_at: agora },
      })
    }
  })

  const valor = Number(plano.valor ?? 0)
  const substituidas = input.substituir ? trocar.length : 0
  return {
    atribuidas: novas.length,
    substituidas,
    ja_tinham: input.substituir ? 0 : trocar.length,
    sem_cliente: semCliente,
    nao_encontradas: pedidos.length - veiculos.length,
    mensal_atribuido: Math.round((novas.length + substituidas) * valor * 100) / 100,
  }
}
