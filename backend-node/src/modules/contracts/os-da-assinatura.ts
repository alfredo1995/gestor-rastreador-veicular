/**
 * Assinar o contrato abre a ordem de instalacao — a Ruptura 2 da vistoria.
 *
 * ─── O que estava quebrado ────────────────────────────────────────────
 *
 * `POST /contracts/sign/:token` gravava `status='assinado'`, a data, o IP, o
 * nome e o CPF de quem assinou. E terminava ali. O documento ficava perfeito e
 * NADA acontecia depois: ninguem no sistema ficava sabendo que havia uma
 * instalacao para fazer. O cliente assinava e esperava — a etapa seguinte
 * dependia de alguem lembrar de abrir a ordem a mao.
 *
 * Em producao isso nunca doeu porque `contracts` estava em ZERO: a ponta do
 * fluxo nunca tinha sido percorrida. Doeria na primeira venda de verdade.
 *
 * ─── Por que UMA ordem, e nao uma por placa ───────────────────────────
 *
 * A tentacao e abrir uma OS por veiculo do cliente. Um contrato de frota tem
 * quarenta placas, e quarenta ordens abertas de uma vez enchem a agenda do
 * tecnico com trabalho que ninguem planejou — e juntar de volta e trabalho
 * manual. O contrato tambem nao diz quantas visitas serao: uma frota parada no
 * patio se instala num dia so.
 *
 * A unidade de "ir ate o cliente" e a ORDEM. Nasce uma; quem opera divide se
 * precisar, que e uma decisao com informacao que o contrato nao tem.
 *
 * ─── Por que a placa so entra quando nao ha duvida ────────────────────
 *
 * Se o cliente tem exatamente UM veiculo sem montagem, nao ha o que escolher e
 * a ordem ja nasce util. Com dois ou mais, escolher seria chutar — e o tecnico
 * chegaria com a placa errada na mao. Sem placa a ordem nasce igual, e a
 * conclusao cobra o vinculo antes de deixar fechar (ver `faltaMontagem`).
 *
 * ─── Por que nao lanca ────────────────────────────────────────────────
 *
 * Quem chama e a rota PUBLICA de assinatura, e quem esta do outro lado e o
 * cliente final. Uma falha aqui devolveria erro a quem acabou de assinar, e
 * ele tentaria de novo — recebendo "este contrato ja foi assinado", que parece
 * defeito. A assinatura, que e o ato juridico, ja esta gravada; a ordem e
 * consequencia administrativa e se abre a mao se preciso. O que nao pode e o
 * silencio: a falha vai para o log com o id do contrato.
 */

import { prisma } from '../../config/database.js'
import { logger } from '../../utils/logger.js'
import * as ordens from '../service-orders/service-orders.service.js'

export interface ResultadoDaAbertura {
  status: 'aberta' | 'ja_existia' | 'falhou'
  service_order_id?: number
  numero_os?: string
  detalhe?: string
}

/**
 * O tipo de servico da ordem nascida de assinatura.
 *
 * Precisa conter "instala" porque e assim que `ehInstalacao` reconhece uma
 * instalacao — e e esse reconhecimento que faz a conclusao exigir montagem e
 * disparar a ativacao comercial. Um tipo diferente aqui abriria uma ordem que
 * fecha sem ativar nada, devolvendo o defeito original por outro caminho.
 */
const TIPO_DE_SERVICO = 'instalacao'

/**
 * A ordem que ESTE contrato ja abriu, se abriu.
 *
 * IDEMPOTENCIA. A rota ja recusa assinar duas vezes, mas a garantia nao pode
 * depender disso: uma reentrega de webhook, um clique duplo em rede lenta ou
 * uma correcao manual de status devolveriam o cliente para ca — e duas ordens
 * abertas para a mesma instalacao mandam dois tecnicos ao mesmo endereco.
 */
async function ordemJaAberta(
  tenantId: number, contratoId: bigint
): Promise<ResultadoDaAbertura | null> {
  const existente = await prisma.service_orders.findFirst({
    where: { tenant_id: BigInt(tenantId), contract_id: contratoId },
    select: { id: true, numero_os: true },
  })
  if (!existente) return null
  return {
    status: 'ja_existia',
    service_order_id: Number(existente.id),
    numero_os: existente.numero_os ?? undefined,
    detalhe: 'ja havia ordem aberta por este contrato',
  }
}

export async function abrirOsPelaAssinatura(
  tenantId: number,
  contrato: { id: bigint; client_id: bigint }
): Promise<ResultadoDaAbertura> {
  try {
    const existente = await ordemJaAberta(tenantId, contrato.id)
    if (existente) return existente

    const vehicleId = await placaSemDuvida(BigInt(tenantId), contrato.client_id)

    const ordem = await ordens.create({
      tipo_servico: TIPO_DE_SERVICO,
      client_id: Number(contrato.client_id),
      contract_id: Number(contrato.id),
      ...(vehicleId ? { vehicle_id: Number(vehicleId) } : {}),
      descricao_problema: 'Instalacao inicial — contrato assinado pelo cliente.',
    }, tenantId)

    logger.info(
      {
        evento: 'os_aberta_pela_assinatura',
        tenant_id: tenantId,
        contrato_id: String(contrato.id),
        os_id: String(ordem.id),
        vehicle_id: vehicleId ? String(vehicleId) : null,
      },
      'ordem de instalacao aberta pela assinatura do contrato'
    )

    return {
      status: 'aberta',
      service_order_id: Number(ordem.id),
      numero_os: ordem.numero_os ?? undefined,
    }
  } catch (e: unknown) {
    const err = e as { message?: string }
    logger.error(
      {
        evento: 'os_da_assinatura_falhou',
        tenant_id: tenantId,
        contrato_id: String(contrato.id),
        erro: err.message ?? '-',
      },
      'contrato assinado mas a ordem de instalacao nao foi aberta — abrir a mao'
    )
    return { status: 'falhou', detalhe: err.message ?? 'erro desconhecido' }
  }
}

/**
 * A placa do cliente, quando ha exatamente uma esperando instalacao.
 *
 * "Esperando instalacao" e nao ter montagem ATIVA: veiculo que ja tem
 * rastreador montado nao e alvo de instalacao inicial. Duas candidatas ou mais
 * devolvem `null` de proposito — ver a nota do topo.
 */
async function placaSemDuvida(tenantId: bigint, clientId: bigint): Promise<bigint | null> {
  const candidatas = await prisma.$queryRaw<Array<{ id: bigint }>>`
    SELECT v.id
      FROM vehicles v
     WHERE v.tenant_id = ${tenantId}
       AND v.client_id = ${clientId}
       AND v.status = 'ativo'
       AND NOT EXISTS (
         SELECT 1 FROM device_assignments da
          WHERE da.tenant_id = ${tenantId}
            AND da.vehicle_id = v.id
            AND da.status = 'ativo'
       )
     LIMIT 2
  `
  return candidatas.length === 1 ? candidatas[0]!.id : null
}
