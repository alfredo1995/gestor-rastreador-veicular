/**
 * A comissao do vendedor nasce na ATIVACAO da placa.
 *
 * ─── O que estava errado ──────────────────────────────────────────────
 *
 * `clients.service.ts` criava a comissao dentro da transacao do CADASTRO do
 * cliente, sobre `clients.valor_mensal`. Isso paga o vendedor antes de existir
 * instalacao, antes de o servico comecar e antes de a empresa receber o
 * primeiro centavo. Negocio que nunca chega a ser instalado ja teve comissao
 * lancada — e nada a estorna.
 *
 * O momento certo esta no contrato que o cliente assina, e e o MESMO que
 * decide a primeira fatura:
 *
 *   6.2   "A prestacao dos servicos tem inicio com a instalacao e ativacao"
 *   12.2  "A primeira mensalidade sera calculada pro rata die a contar da
 *          DATA DE ATIVACAO"
 *
 * Comissao e faturamento passam a comecar juntos. E o unico jeito de a
 * comissao nunca ser paga sobre receita que nao entrou.
 *
 * ─── Quem recebe: UMA fonte, escolhida por uma pessoa ─────────────────
 *
 * `service_orders.seller_id` — o vendedor DESTA ordem, apontando para
 * `sellers` (quem recebe), gravado por alguem na tela.
 *
 * Havia dois candidatos a "reserva", e os dois foram recusados:
 *
 *   `clients.vendedor_id`  diz quem vendeu o CLIENTE. Usar aqui pagaria a
 *                          quem vendeu o cliente por uma placa ativada anos
 *                          depois, que pode ter sido vendida por outra pessoa.
 *                          E a heranca silenciosa que a v6.8.25 ja recusou —
 *                          la a tela SUGERE esse vendedor no formulario da OS,
 *                          visivel e editavel, e e assim que ele chega aqui:
 *                          por escolha, e nao por deducao.
 *
 *   `plan_vehicle.vendedor_id`  e AMBIGUA hoje. Nenhuma tela a preenche,
 *                          nenhuma linha de codigo a lia, e o nome sugere
 *                          `users` (como `clients.vendedor_id`) enquanto a
 *                          coerencia sugere `sellers`. Com zero linhas em
 *                          producao, nao ha dado que resolva. Decidir no
 *                          escuro poria dinheiro no nome de alguem por causa
 *                          de uma coluna que ninguem nunca preencheu.
 *
 * Sem vendedor na OS, nao nasce comissao — e o motivo fica registrado, em vez
 * de a linha simplesmente nao aparecer.
 *
 * ─── Sobre QUAL valor ─────────────────────────────────────────────────
 *
 * O preco da PLACA (`plan_vehicle` -> `plans.valor`), que e o mesmo que a
 * fatura cobra. Nao `clients.valor_mensal`: aquele e por cliente e esta sendo
 * aposentado, e um cliente com dez placas nao tem "um" valor.
 *
 * Consequencia direta, e ela e esperada: enquanto `plan_vehicle` estiver vazia
 * (0 linhas em 27/08/2026), nenhuma ativacao gera comissao — sai
 * `sem_preco_na_placa`. Preencher o preco por placa e o item 2 do plano, e e
 * ele que destrava este.
 *
 * ─── So o efeito NOVA ─────────────────────────────────────────────────
 *
 * `HERDA` e a troca de equipamento: a placa JA estava ativa e a prestacao
 * nunca parou. Pagar comissao ali pagaria de novo por uma venda antiga toda
 * vez que o aparelho quebrasse.
 *
 * ─── Por que nao lanca ────────────────────────────────────────────────
 *
 * Mesma regra da ativacao e do NPS: a OS FOI concluida e o tecnico ja foi
 * embora. Comissao que faltou se lanca na tela; OS travada para sempre, nao.
 */

import { prisma } from '../../config/database.js'
import { logger } from '../../utils/logger.js'
import { EFEITO, type EfeitoNaAtivacao } from './tipo-de-servico.catalogo.js'

/** Dias entre a ativacao e a data em que a comissao fica disponivel. */
const DIAS_PARA_RECEBER = 30

export interface ResultadoDaComissao {
  status:
    | 'comissionada'
    | 'nao_comissiona'
    | 'sem_vendedor_na_os'
    | 'vendedor_inativo'
    | 'sem_preco_na_placa'
    | 'percentual_zero'
    | 'ja_comissionada'
    | 'comissao_falha'
  detalhe: string
  valor?: number
}

/** O preco que a placa paga — a mesma fonte que a fatura usa. */
async function precoDaPlaca(tenantId: bigint, vehicleId: bigint): Promise<number | null> {
  const linhas = await prisma.$queryRaw<Array<{ valor: unknown }>>`
    SELECT p.valor
      FROM plan_vehicle pv
      JOIN plans p ON p.id = pv.plan_id AND p.tenant_id = pv.tenant_id
     WHERE pv.tenant_id = ${tenantId} AND pv.vehicle_id = ${vehicleId}
     LIMIT 1
  `
  const v = linhas[0]?.valor
  if (v == null) return null
  const n = Number(v)
  return Number.isFinite(n) && n > 0 ? n : null
}

/**
 * Percentual de `sellers.comissao` sobre a mensalidade, em reais.
 *
 * `Math.round(valor * pct) / 100` e a MESMA conta do caminho antigo, de
 * proposito: mudar a formula seria decisao comercial, e nao faz parte de mover
 * o momento. Para R$ 59,90 a 5% da R$ 3,00 — arredondado ao centavo.
 */
export function valorDaComissao(mensalidade: number, percentual: number): number {
  return Math.round(mensalidade * percentual) / 100
}

interface Entrada {
  tenantId: bigint
  efeito: EfeitoNaAtivacao
  osId: bigint
  vehicleId: bigint
  montagemId: bigint
  agora: Date
}

/** O vendedor e o valor, quando existem — ou a razao para nao comissionar. */
type Apuracao =
  | { ok: true; sellerId: bigint; valor: number }
  | { ok: false; recusa: ResultadoDaComissao }

/**
 * TODAS as razoes para nao comissionar, reunidas e em ordem.
 *
 * Separada de `comissionarAtivacao` pelo mesmo motivo que `gravarAtivacao` e
 * separada de `ativarPelaConclusaoDaOs`, e que a v6.8.12 ja tinha aplicado a
 * `dunning.reativacao`: aqui estao as recusas, la esta o ato. Intercaladas,
 * a ultima razao ficava a trinta linhas da primeira, e a funcao passava do
 * teto de tamanho e de complexidade do lint.
 */
async function apurar(p: Entrada): Promise<Apuracao> {
  if (p.efeito !== EFEITO.NOVA) {
    return { ok: false, recusa: {
      status: 'nao_comissiona',
      detalhe: 'a placa ja estava ativa: troca de equipamento nao e venda nova',
    } }
  }

  // Idempotencia em codigo; o indice unico parcial de repetiveis/08 e o que
  // garante quando duas conclusoes chegam juntas.
  const ja = await prisma.seller_commissions.findFirst({
    where: { tenant_id: p.tenantId, device_assignment_id: p.montagemId },
    select: { id: true },
  })
  if (ja) {
    return { ok: false, recusa: {
      status: 'ja_comissionada',
      detalhe: `comissao ${ja.id} ja existe para esta montagem`,
    } }
  }

  const os = await prisma.service_orders.findFirst({
    where: { id: p.osId, tenant_id: p.tenantId },
    select: { seller_id: true },
  })
  if (!os?.seller_id) {
    return { ok: false, recusa: {
      status: 'sem_vendedor_na_os',
      detalhe: 'a ordem nao tem vendedor: sem a quem comissionar',
    } }
  }

  const vendedor = await prisma.sellers.findFirst({
    where: { id: os.seller_id, tenant_id: p.tenantId, status: 'ativo' },
    select: { id: true, comissao: true },
  })
  if (!vendedor) {
    // O vendedor da ordem foi inativado entre a venda e a instalacao. Nao e
    // erro: e informacao para quem for pagar decidir.
    return { ok: false, recusa: {
      status: 'vendedor_inativo',
      detalhe: `vendedor ${os.seller_id} nao esta ativo`,
    } }
  }

  const mensalidade = await precoDaPlaca(p.tenantId, p.vehicleId)
  if (mensalidade === null) {
    return { ok: false, recusa: {
      status: 'sem_preco_na_placa',
      detalhe: 'a placa nao tem plano: sem valor sobre o que comissionar',
    } }
  }

  const percentual = Number(vendedor.comissao ?? 0)
  if (percentual <= 0) {
    return { ok: false, recusa: { status: 'percentual_zero', detalhe: 'o vendedor tem comissao 0%' } }
  }

  return { ok: true, sellerId: vendedor.id, valor: valorDaComissao(mensalidade, percentual) }
}

/**
 * Lanca a comissao da ativacao desta montagem.
 *
 * Chamada de dentro de `gravarAtivacao`, logo apos a data ser gravada: quem
 * ativa e quem comissiona, e separa-las deixaria a comissao dependendo de por
 * qual porta a OS foi fechada — que foi o defeito que a v6.8.14 corrigiu para
 * a propria ativacao.
 */
export async function comissionarAtivacao(p: Entrada): Promise<ResultadoDaComissao> {
  try {
    const apuracao = await apurar(p)
    if (!apuracao.ok) return apuracao.recusa

    const dataReceber = new Date(p.agora)
    dataReceber.setDate(dataReceber.getDate() + DIAS_PARA_RECEBER)

    const linha = await prisma.seller_commissions.create({
      data: {
        tenant_id: p.tenantId,
        seller_id: apuracao.sellerId,
        device_assignment_id: p.montagemId,
        vehicle_id: p.vehicleId,
        origem: 'ativacao',
        valor: apuracao.valor,
        status: 'pendente',
        data_receber: dataReceber,
        created_at: p.agora,
      },
      select: { id: true },
    })

    logger.info(
      {
        evento: 'comissao_por_ativacao',
        tenant_id: String(p.tenantId),
        os_id: String(p.osId),
        montagem_id: String(p.montagemId),
        vehicle_id: String(p.vehicleId),
        seller_id: String(apuracao.sellerId),
        valor: apuracao.valor,
      },
      'comissao lancada pela ativacao da placa'
    )

    return {
      status: 'comissionada',
      detalhe: `comissao ${linha.id} de R$ ${apuracao.valor.toFixed(2)} para o vendedor ${apuracao.sellerId}`,
      valor: apuracao.valor,
    }
  } catch (e: unknown) {
    const err = e as { message?: string }
    logger.error(
      { evento: 'comissao_por_ativacao_falhou', os_id: String(p.osId), erro: err.message ?? '-' },
      'falha ao lancar comissao na ativacao'
    )
    return { status: 'comissao_falha', detalhe: err.message ?? 'erro desconhecido' }
  }
}
