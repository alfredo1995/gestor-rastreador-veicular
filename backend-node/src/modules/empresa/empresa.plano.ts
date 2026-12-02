/**
 * "Ja passei do meu plano?" — a pergunta que o painel respondia so de canto.
 *
 * ─── O que existia ────────────────────────────────────────────────────
 *
 * O numero do teto esta em `platform_plans.max_veiculos` desde sempre, e o
 * Dashboard ja mostrava "X / Y veiculos" num canto do cabecalho. So que
 * mostrar nao e avisar: o operador cadastra a placa 102 na tela de Veiculos,
 * nada acontece, e o estouro so aparece para quem for ao Dashboard e reparar
 * em dois numeros pequenos lado a lado. Ninguem repara.
 *
 * Passar do plano nao e erro de quem cadastra — e uma conversa comercial que
 * precisa comecar. Quanto mais tarde comeca, maior a diferenca a acertar.
 *
 * ─── O numero e o MESMO que o Dashboard mostra, de proposito ──────────
 *
 * Placas nao canceladas (`status <> 'cancelado'`), que e exatamente o que
 * `dashboard.service.ts` conta como `veiculos_total` e exibe ao lado do
 * limite. Dois numeros diferentes para a mesma pergunta, um no aviso e outro
 * no painel, e o defeito que este repositorio ja pagou caro outras vezes —
 * quem ve a divergencia para de confiar nos dois.
 *
 * Nao e o mesmo criterio da COBRANCA, e isso e consciente: a fatura conta
 * placa ATIVADA (`ativado_em`, ver [[mrr-le-o-plano-da-placa]]). O aviso usa
 * o numero maior porque ele chega antes — avisar cedo demais custa uma
 * conversa; avisar tarde custa a diferenca de um mes.
 *
 * ─── Quando NAO avisar, que e metade do trabalho ──────────────────────
 *
 * Alarme que dispara sem ter o que fazer ensina a ignorar todos os outros
 * ([[alarme-repetido-desliga-o-verdadeiro]]). Dois casos calam este aqui:
 *
 *   sem plano     `platform_plan_id` nulo — nao se estoura um teto que nao
 *                 existe, e o pedido seria "aumente um plano que voce nao
 *                 tem";
 *   sob consulta  a faixa "acima de 10.000 placas" nao tem preco de tabela
 *                 (`sob_consulta = 1`). O `max_veiculos` dela e um rotulo,
 *                 nao um teto, e tratar como limite acusaria estouro em quem
 *                 ja esta no contrato maior que existe.
 */

import { prisma } from '../../config/database.js'

export interface UsoDoPlano {
  plano_nome: string | null
  /** Onde a faixa comeca. "50 a 101 placas" precisa dos dois numeros. */
  min_veiculos: number | null
  max_veiculos: number | null
  /** Placas nao canceladas. Mesmo criterio do `veiculos_total` do Dashboard. */
  usados: number
  /** Quanto ainda cabe. Nulo quando nao ha teto que valha. */
  restantes: number | null
  /** Quanto passou do teto. Zero quando nao estourou. */
  excedentes: number
  estourou: boolean
  /** Faixa sem preco de tabela: o teto e rotulo, nao limite. */
  sob_consulta: boolean
}

export async function usoDoPlano(tenantId: number): Promise<UsoDoPlano> {
  const id = BigInt(tenantId)

  const [tenant, contagem] = await Promise.all([
    prisma.tenants.findUnique({
      where: { id },
      select: {
        platform_plan: {
          select: { nome: true, min_veiculos: true, max_veiculos: true, sob_consulta: true },
        },
      },
    }),
    prisma.vehicles.count({ where: { tenant_id: id, status: { not: 'cancelado' } } }),
  ])

  const plano = tenant?.platform_plan ?? null
  const sobConsulta = (plano?.sob_consulta ?? 0) === 1
  // Teto que vale: existe, e maior que zero, e nao e faixa sob consulta.
  const teto = plano && !sobConsulta && plano.max_veiculos > 0 ? plano.max_veiculos : null

  const excedentes = teto !== null ? Math.max(0, contagem - teto) : 0

  return {
    plano_nome: plano?.nome ?? null,
    min_veiculos: plano?.min_veiculos ?? null,
    max_veiculos: plano?.max_veiculos ?? null,
    usados: contagem,
    restantes: teto !== null ? Math.max(0, teto - contagem) : null,
    excedentes,
    estourou: excedentes > 0,
    sob_consulta: sobConsulta,
  }
}
