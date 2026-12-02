import { prisma, sql, empty } from '../../config/database.js'
import { errors } from '../../core/response.js'
import { logger } from '../../utils/logger.js'
import { registrarAto } from '../../observabilidade/atos.js'

/** Data -> 'YYYY-MM-DD', o formato que a tela e a fatura usam. */
const iso = (d: Date) => d.toISOString().slice(0, 10)

export interface ListParams {
  tenantId: number
  page: number
  per_page: number
  search?: string
  status?: string
}

export async function list(p: ListParams) {
  const tid = BigInt(p.tenantId)
  const search = p.search ? `%${p.search}%` : null

  const filterSearch = search
    ? sql`AND (v.placa LIKE ${search} OR v.modelo LIKE ${search} OR d.imei LIKE ${search} OR ch.numero LIKE ${search} OR c.nome LIKE ${search})`
    : empty
  const filterStatus = p.status ? sql`AND da.status = ${p.status}` : empty

  const totalRows = await prisma.$queryRaw<Array<{ total: bigint }>>`
    SELECT COUNT(*) AS total FROM device_assignments da
    LEFT JOIN vehicles v ON v.id = da.vehicle_id AND v.tenant_id = da.tenant_id
    LEFT JOIN devices d ON d.id = da.device_id AND d.tenant_id = da.tenant_id
    LEFT JOIN chips ch ON ch.id = da.chip_id AND ch.tenant_id = da.tenant_id
    LEFT JOIN clients c ON c.id = v.client_id AND c.tenant_id = v.tenant_id
    WHERE da.tenant_id = ${tid} ${filterSearch} ${filterStatus}
  `
  const total = Number(totalRows[0]?.total ?? 0)

  // As TRES pecas do cartao de montagem desenham o proprio dado:
  //   veiculo    -> `tipo`/`tipo_veiculo` dao a forma, `cor` da o preenchimento
  //   rastreador -> `tecnologia` da o numero de ondas (2G tem UMA, e 2G importa:
  //                 as operadoras estao desligando a rede)
  //   chip       -> `multioperadora` marca o SIM que tem rede reserva (3 em 566)
  // Ver `components/IconeDo*.jsx` no painel.
  // `service_order_id`: a ordem que gerou a montagem. A ficha do cartao
  // (09/10/2026) leva dela para a OS — "de onde nasceu este conjunto" so era
  // respondivel abrindo a ordem e procurando a placa.
  const items = await prisma.$queryRaw`
    SELECT da.id, da.device_id, da.vehicle_id, da.chip_id,
           da.data_instalacao, da.data_remocao, da.status, da.ativado_em,
           da.service_order_id,
           v.placa, v.marca, v.modelo AS veiculo_modelo, v.cor, v.ano,
           v.tipo, v.tipo_veiculo,
           d.imei, d.modelo AS device_modelo, d.fabricante, d.tecnologia,
           ch.iccid, ch.numero AS chip_numero, ch.operadora, ch.multioperadora,
           c.nome AS client_nome, c.id AS client_id
    FROM device_assignments da
    LEFT JOIN vehicles v ON v.id = da.vehicle_id AND v.tenant_id = da.tenant_id
    LEFT JOIN devices d ON d.id = da.device_id AND d.tenant_id = da.tenant_id
    LEFT JOIN chips ch ON ch.id = da.chip_id AND ch.tenant_id = da.tenant_id
    LEFT JOIN clients c ON c.id = v.client_id AND c.tenant_id = v.tenant_id
    WHERE da.tenant_id = ${tid} ${filterSearch} ${filterStatus}
    ORDER BY da.created_at DESC
    LIMIT ${p.per_page} OFFSET ${(p.page - 1) * p.per_page}
  `

  return { items, total }
}

export async function available(tenantId: number) {
  const tid = BigInt(tenantId)
  const [vehicles, devices, chips] = await Promise.all([
    prisma.$queryRaw`
      SELECT v.id, v.placa, v.marca, v.modelo, v.cor, v.ano, v.tipo, v.tipo_veiculo, c.nome AS client_nome
      FROM vehicles v
      LEFT JOIN clients c ON c.id = v.client_id AND c.tenant_id = v.tenant_id
      WHERE v.tenant_id = ${tid} AND v.status = 'ativo'
        AND v.id NOT IN (
          SELECT vehicle_id FROM device_assignments WHERE tenant_id = ${tid} AND status = 'ativo'
        )
      ORDER BY v.placa ASC
    `,
    prisma.$queryRaw`
      SELECT d.id, d.imei, d.modelo, d.fabricante
      FROM devices d
      WHERE d.tenant_id = ${tid} AND d.status IN ('estoque', 'ativo')
        AND d.id NOT IN (
          SELECT device_id FROM device_assignments WHERE tenant_id = ${tid} AND status = 'ativo'
        )
      ORDER BY d.imei ASC
    `,
    prisma.$queryRaw`
      SELECT ch.id, ch.iccid, ch.numero, ch.operadora
      FROM chips ch
      WHERE ch.tenant_id = ${tid} AND ch.status = 'disponivel'
        AND ch.id NOT IN (
          SELECT chip_id FROM device_assignments WHERE tenant_id = ${tid} AND status = 'ativo' AND chip_id IS NOT NULL
        )
      ORDER BY ch.numero ASC
    `,
  ])
  return { vehicles, devices, chips }
}

export interface CreateInput {
  vehicle_id: number
  device_id: number
  chip_id?: number | null
  data_instalacao: string
  /**
   * A ordem de servico em que esta montagem esta nascendo.
   *
   * Ate 26/08/2026 a OS e a montagem NAO SE CONHECIAM: nao havia coluna
   * ligando as duas, e a ativacao comercial adivinhava o vinculo pelo
   * `vehicle_id` — o que erra em veiculo com troca de rastreador (duas
   * montagens, uma historica) e em segunda OS no mesmo veiculo.
   *
   * Opcional de proposito: montagem tambem nasce fora de ordem nenhuma, na
   * migracao de uma base que ja existia. Foi assim que as 403 de producao
   * entraram.
   */
  service_order_id?: number | null
}

/**
 * Confere que veiculo, rastreador e chip sao MESMO desta empresa.
 *
 * Os ids chegam no corpo da requisicao, escolhidos por quem chama. As
 * checagens de "ja esta ocupado" logo abaixo filtram por tenant e por isso
 * NAO encontram nada quando o id e da concorrente — o que fazia a montagem
 * seguir adiante e, dentro da transacao, gravar `status` no `devices` e no
 * `chips` de outra empresa. A resposta ainda devolvia placa, IMEI, ICCID e
 * nome do cliente da vitima, porque o SELECT final busca por id da montagem.
 *
 * A mensagem e a mesma de "nao encontrado" de proposito: quem sonda ids nao
 * deve conseguir distinguir "existe, mas e de outro" de "nao existe".
 */
async function exigirDoTenant(
  tid: bigint,
  vehicleId: bigint,
  deviceId: bigint,
  chipId: bigint | null
): Promise<void> {
  const [veiculo, rastreador, chip] = await Promise.all([
    prisma.vehicles.findFirst({ where: { id: vehicleId, tenant_id: tid }, select: { id: true } }),
    prisma.devices.findFirst({ where: { id: deviceId, tenant_id: tid }, select: { id: true } }),
    chipId ? prisma.chips.findFirst({ where: { id: chipId, tenant_id: tid }, select: { id: true } }) : Promise.resolve(null),
  ])

  if (!veiculo) throw errors.notFound('Veículo não encontrado.')
  if (!rastreador) throw errors.notFound('Rastreador não encontrado.')
  if (chipId && !chip) throw errors.notFound('Chip não encontrado.')
}

export async function create(input: CreateInput, tenantId: number) {
  const tid = BigInt(tenantId)
  const vehicleId = BigInt(input.vehicle_id)
  const deviceId = BigInt(input.device_id)
  const chipId = input.chip_id ? BigInt(input.chip_id) : null

  // Antes de qualquer outra coisa: os tres ids vieram do corpo e precisam ser
  // desta empresa. Ver a nota em exigirDoTenant.
  await exigirDoTenant(tid, vehicleId, deviceId, chipId)

  // Validacoes pre-transacao (mensagens claras p/ usuario)
  const [vehicleBusy, deviceBusy] = await Promise.all([
    prisma.device_assignments.findFirst({ where: { vehicle_id: vehicleId, tenant_id: tid, status: 'ativo' } }),
    prisma.device_assignments.findFirst({ where: { device_id: deviceId, tenant_id: tid, status: 'ativo' } }),
  ])
  if (vehicleBusy) throw errors.unprocessable('Este veículo já possui uma montagem ativa. Remova antes de criar outra.')
  if (deviceBusy) throw errors.unprocessable('Este dispositivo já esta vinculado a outro veículo. Remova antes.')

  if (chipId) {
    const chipBusy = await prisma.device_assignments.findFirst({
      where: { chip_id: chipId, tenant_id: tid, status: 'ativo' },
    })
    if (chipBusy) throw errors.unprocessable('Este chip já esta vinculado a outro dispositivo. Remova antes.')
  }

  const ordemId = await conferirOrdem(tid, input.service_order_id)

  const created = await prisma.$transaction(async (tx) => {
    const a = await tx.device_assignments.create({
      data: {
        tenant_id: tid,
        service_order_id: ordemId,
        device_id: deviceId,
        vehicle_id: vehicleId,
        chip_id: chipId,
        data_instalacao: new Date(input.data_instalacao),
        status: 'ativo',
        created_at: new Date(),
        updated_at: new Date(),
      },
    })

    // A ORDEM APRENDE A PLACA COM A MONTAGEM.
    //
    // O tecnico abre a ordem antes de saber em qual veiculo vai mexer — e a
    // ordem nascida da assinatura do contrato so preenche a placa quando ha
    // uma candidata unica. Sem esta linha, ele montaria o conjunto e ainda
    // assim seria barrado ao concluir, com "vincule o veiculo a esta ordem",
    // sem entender o que mais falta: ele acabou de escolher a placa.
    //
    // So preenche o que estava VAZIO. Sobrescrever seria mudar, pelas costas,
    // qual veiculo a ordem diz que atendeu.
    if (ordemId) {
      await tx.service_orders.updateMany({
        where: { id: ordemId, tenant_id: tid, vehicle_id: null },
        data: { vehicle_id: vehicleId, updated_at: new Date() },
      })
    }
    await tx.devices.update({
      where: { id: deviceId },
      data: { status: 'instalado', updated_at: new Date() },
    })
    if (chipId) {
      await tx.chips.update({
        where: { id: chipId },
        data: { status: 'em_uso', updated_at: new Date() },
      })
    }
    return a
  })

  // Retorna view enriquecida (mesmo shape do PHP)
  const detail = await prisma.$queryRaw<Array<Record<string, unknown>>>`
    SELECT da.*, v.placa, v.marca, v.modelo AS veiculo_modelo, v.cor, v.tipo, v.tipo_veiculo,
           d.imei, d.modelo AS device_modelo, d.fabricante, d.tecnologia,
           ch.iccid, ch.numero AS chip_numero, ch.operadora, ch.multioperadora,
           c.nome AS client_nome
    FROM device_assignments da
    LEFT JOIN vehicles v ON v.id = da.vehicle_id AND v.tenant_id = da.tenant_id
    LEFT JOIN devices d ON d.id = da.device_id AND d.tenant_id = da.tenant_id
    LEFT JOIN chips ch ON ch.id = da.chip_id AND ch.tenant_id = da.tenant_id
    LEFT JOIN clients c ON c.id = v.client_id AND c.tenant_id = v.tenant_id
    WHERE da.id = ${created.id}
  `
  return detail[0]
}

/**
 * Confere que a ordem informada e MESMO desta empresa.
 *
 * O id chega no corpo da requisicao. Sem esta checagem, uma empresa amarraria
 * a propria montagem a ordem de servico de outra — e a ativacao comercial da
 * vitima passaria a encontrar equipamento que nao e dela, com a data de
 * inicio de cobranca junto. Mesmo cuidado de `exigirDoTenant`.
 */
async function conferirOrdem(tid: bigint, id: number | null | undefined): Promise<bigint | null> {
  if (id == null) return null
  const ordem = await prisma.service_orders.findFirst({
    where: { id: BigInt(id), tenant_id: tid },
    select: { id: true },
  })
  if (!ordem) throw errors.notFound('Ordem de serviço não encontrada.')
  return ordem.id
}

/**
 * Ativacao comercial de placas PELO GESTOR — o ato que o sync NAO faz.
 *
 * ─── Por que existe ───────────────────────────────────────────────────
 *
 * Sincronizar o cadastro da plataforma monta o conjunto (device_assignments
 * com `status='ativo'`) mas deixa `ativado_em` NULO de proposito: montar nao e
 * comecar a cobrar. Quem inicia a cobranca e a ATIVACAO, e ela e decisao de
 * gestao — nunca um efeito colateral de sincronizar. Ate 28/09/2026 a unica
 * forma de ativar era concluir uma OS (`ativarPelaConclusaoDaOs`); placa vinda
 * do sync, sem OS, so era ativavel por SQL na mao — foi assim que a empresa 65
 * (DRIVE) entrou faturavel sem ninguem decidir. Esta funcao fecha o buraco: o
 * gestor marca uma ou mais placas montadas e ATIVA.
 *
 * ─── Por que NAO comissiona ───────────────────────────────────────────
 *
 * A comissao mora na conclusao da OS (`comissao-da-ativacao.ts`), presa a uma
 * venda/vendedor. Placa trazida pelo sync nao tem OS nem venda rastreada aqui —
 * comissionar seria inventar credito para vendedor nenhum. Se um dia essas
 * placas precisarem de comissao, ela entra pela ordem de servico, nao por aqui.
 *
 * ─── A data ───────────────────────────────────────────────────────────
 *
 * `ativarEm` (opcional) e o marco da clausula 12.2 (primeira mensalidade pro
 * rata) e 13.1 (vigencia). Default: hoje. Recusa data no FUTURO — ativar
 * "amanha" cobraria por um servico que ainda nao comecou. Idempotente: placa
 * que ja tem `ativado_em` nao e mexida (a data que a fatura ja usou nao se
 * move).
 */
export interface AtivarInput {
  tenantId: number
  ids: number[]
  ativarEm?: string | null
}

interface MontagemAlvo { id: bigint; status: string; ativado_em: Date | null; vehicle_id: bigint | null }

/** A data do marco (12.2/13.1). Default hoje; futuro recusado. */
function dataDeAtivacao(ativarEm: string | null | undefined, agora: Date): Date {
  if (!ativarEm) return agora
  const d = new Date(`${ativarEm}T00:00:00`)
  if (Number.isNaN(d.getTime())) throw errors.unprocessable('Data de ativação inválida.')
  // Futuro nao: a data vira dinheiro na primeira fatura (pro rata da 12.2).
  if (d.getTime() > agora.getTime()) throw errors.unprocessable('A data de ativação não pode ser no futuro.')
  return d
}

/** O desfecho de UMA placa, sem tocar no banco — so a leitura ja classifica. */
function classificar(rawId: number, m: MontagemAlvo | undefined, desde: Date): { id: number; status: string; detalhe: string } {
  if (!m) return { id: rawId, status: 'nao_encontrada', detalhe: 'montagem nao e desta empresa ou nao existe' }
  if (m.status !== 'ativo') return { id: rawId, status: 'removida', detalhe: 'montagem removida nao ativa' }
  if (m.ativado_em) return { id: rawId, status: 'ja_ativada', detalhe: `ativa desde ${iso(m.ativado_em)}` }
  return { id: rawId, status: 'ativada', detalhe: `ativa desde ${iso(desde)}` }
}

/** Auditoria de UMA ativacao — cliente para dizer de quem e a cobranca que comeca. */
async function auditarAtivacao(tenantId: number, tid: bigint, m: MontagemAlvo, desde: Date): Promise<void> {
  const veiculo = m.vehicle_id
    ? await prisma.vehicles.findFirst({ where: { id: m.vehicle_id, tenant_id: tid }, select: { client_id: true } })
    : null
  await registrarAto({
    tenantId,
    ato: 'placa_ativada_comercialmente',
    entidade: 'device_assignments',
    registroId: m.id,
    clienteId: veiculo?.client_id ? Number(veiculo.client_id) : null,
    ok: true,
    resumo: `ativada desde ${iso(desde)} pelo gestor`,
    porConta: 'ativacao-manual',
  })
}

export async function ativarMontagens(p: AtivarInput) {
  const tid = BigInt(p.tenantId)
  const agora = new Date()
  const desde = dataDeAtivacao(p.ativarEm, agora)

  // Uma leitura so (nada de N+1): traz as montagens desta empresa entre as
  // pedidas. `classificar` responde por cada id — inclusive as que nao vieram.
  const encontradas = await prisma.device_assignments.findMany({
    where: { id: { in: p.ids.map((n) => BigInt(n)) }, tenant_id: tid },
    select: { id: true, status: true, ativado_em: true, vehicle_id: true },
  })
  const porId = new Map(encontradas.map((m) => [Number(m.id), m]))
  const resultados = p.ids.map((rawId) => classificar(rawId, porId.get(rawId), desde))

  // So as montadas e ainda NAO ativadas. O `ativado_em: null` no updateMany
  // torna a operacao idempotente no BANCO: duplo clique ou corrida nao move a
  // data que a fatura ja usou.
  const paraAtivar = encontradas.filter((m) => m.status === 'ativo' && !m.ativado_em)
  if (paraAtivar.length > 0) {
    await prisma.device_assignments.updateMany({
      where: { id: { in: paraAtivar.map((m) => m.id) }, tenant_id: tid, ativado_em: null },
      data: { ativado_em: desde, updated_at: agora },
    })
    await Promise.all(paraAtivar.map((m) => auditarAtivacao(p.tenantId, tid, m, desde)))
    logger.info(
      { evento: 'ativacao_comercial_pelo_gestor', tenant_id: String(tid), quantidade: paraAtivar.length, desde: iso(desde) },
      'placas ativadas comercialmente pelo gestor (sem OS, sem comissao)'
    )
  }

  return { ativadas: paraAtivar.length, total: p.ids.length, desde: iso(desde), resultados }
}

export async function destroy(id: number, tenantId: number) {
  const tid = BigInt(tenantId)
  const aid = BigInt(id)
  const assignment = await prisma.device_assignments.findFirst({
    where: { id: aid, tenant_id: tid },
  })
  if (!assignment) throw errors.notFound('Montagem não encontrada.')

  await prisma.$transaction(async (tx) => {
    // CONDICIONAL: so a remocao que de fato acontecer devolve o equipamento.
    //
    // Ate 17/09/2026 a busca nao filtrava status e o update era incondicional.
    // Uma segunda remocao da MESMA montagem (duplo clique, requisicao repetida)
    // devolvia ao estoque um rastreador que ja tinha sido montado em outro
    // veiculo — e dali em diante o estoque mentia: o aparelho aparecia
    // disponivel estando em campo, e a sincronizacao deixava de remonta-lo.
    const removida = await tx.device_assignments.updateMany({
      where: { id: aid, tenant_id: BigInt(tenantId), status: 'ativo' },
      data: { status: 'removido', data_remocao: new Date(), updated_at: new Date() },
    })
    if (removida.count === 0) {
      throw errors.unprocessable('Esta montagem já foi removida.')
    }

    // O rastreador so volta ao estoque se nao estiver em OUTRA montagem ativa:
    // depois de remontado, quem manda e a montagem nova.
    const aindaMontado = await tx.device_assignments.findFirst({
      where: { tenant_id: BigInt(tenantId), device_id: assignment.device_id, status: 'ativo' },
      select: { id: true },
    })
    if (!aindaMontado) {
      await tx.devices.update({
        where: { id: assignment.device_id },
        data: { status: 'estoque', updated_at: new Date() },
      })
    }

    if (assignment.chip_id) {
      const chipEmUso = await tx.device_assignments.findFirst({
        where: { tenant_id: BigInt(tenantId), chip_id: assignment.chip_id, status: 'ativo' },
        select: { id: true },
      })
      if (!chipEmUso) {
        await tx.chips.update({
          where: { id: assignment.chip_id },
          data: { status: 'disponivel', updated_at: new Date() },
        })
      }
    }
  })
}
