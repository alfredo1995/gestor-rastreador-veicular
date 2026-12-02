/**
 * Disparo de WhatsApp em massa.
 *
 * ─── Por que isto nao e um `for` em cima de `/whatsapp/send` ──────────
 *
 * Porque manda para 110 pessoas de uma vez e nao tem desfazer. Mensagem
 * enviada nao volta, e um erro de digitacao no texto vira 110 clientes lendo
 * o erro. As decisoes abaixo existem por causa disso, e nao por gosto:
 *
 *  1. **Previa obrigatoria.** `confirmar: false` (o padrao) NAO enfileira: diz
 *     quantos vao receber, quem sao os primeiros e quantos ficaram de fora, e
 *     por que. O sistema de origem tinha uma caixinha "Autorizo o Disparo",
 *     que e assinatura em branco — o operador marca sem saber o tamanho.
 *
 *  2. **Enfileira, nao envia.** As linhas vao para `whatsapp_queue` e quem
 *     entrega e o worker `fila-whatsapp`, que ja sabe repetir com backoff e
 *     registrar o motivo da falha. Enviar aqui, em laco, prenderia a
 *     requisicao por minutos e perderia tudo se ela caisse no meio.
 *
 *  3. **Um numero recebe UMA vez.** Dois cadastros da mesma pessoa, ou o mesmo
 *     telefone em cliente e responsavel, produziriam duas mensagens iguais no
 *     mesmo aparelho — que e como se perde um cliente.
 *
 *  4. **Teto por disparo.** Um filtro mais largo do que se pensava e a forma
 *     mais comum de mandar para a base inteira sem querer.
 */

import { z } from 'zod'
import { prisma } from '../../config/database.js'
import { errors } from '../../core/response.js'
import { logger } from '../../utils/logger.js'
import { hojeComoDia } from '../../core/dates.js'

/**
 * Teto de destinatarios por disparo.
 *
 * Nao e limite tecnico — a fila aguenta mais. E o ponto em que "mandei sem
 * querer" deixa de ser um susto e vira um problema com a operadora, que
 * bloqueia numero por volume atipico.
 */
export const TETO_POR_DISPARO = 500

export const PUBLICOS = ['todos', 'ativos', 'inadimplentes', 'com_fatura_vencida'] as const
export type Publico = (typeof PUBLICOS)[number]

export const massaSchema = z.object({
  mensagem: z.string().min(5).max(1000),
  publico: z.enum(PUBLICOS).default('ativos'),
  /** Sem isto, a chamada e so previa. */
  confirmar: z.boolean().default(false),
})

export interface Destinatario {
  client_id: number
  nome: string
  numero: string
}

interface Descartado {
  nome: string
  motivo: string
}

/** So digitos. O que sobra vazio nao e telefone. */
function normalizarNumero(bruto: unknown): string {
  return String(bruto ?? '').replace(/\D/g, '')
}

/**
 * Quem receberia, e quem NAO receberia — com o motivo.
 *
 * Devolver so a lista boa esconderia o caso que mais confunde: o operador
 * seleciona 110 clientes, 23 nao tem telefone, e a tela diz "87 enviados" sem
 * dizer que 23 ficaram para tras.
 */
export async function publicoDoDisparo(
  tenantId: number,
  publico: Publico
): Promise<{ destinatarios: Destinatario[]; descartados: Descartado[] }> {
  const tid = BigInt(tenantId)

  let clientes: Array<{ id: bigint; nome: string; whatsapp: string | null; telefone: string | null }>

  if (publico === 'com_fatura_vencida') {
    // Mesma definicao de "vencida" do resto do sistema: pendente com
    // vencimento no passado. Ver invoices.service.filtroDeSituacao.
    clientes = await prisma.$queryRaw`
      SELECT DISTINCT c.id, c.nome, c.whatsapp, c.telefone
      FROM clients c
      JOIN invoices inv ON inv.client_id = c.id AND inv.tenant_id = c.tenant_id
      WHERE c.tenant_id = ${tid}
        AND inv.status = 'pendente' AND inv.vencimento < ${hojeComoDia()}
      ORDER BY c.nome
    `
  } else {
    const filtro =
      publico === 'ativos' ? { status: 'ativo' }
        : publico === 'inadimplentes' ? { status: 'inadimplente' }
          : {}
    clientes = await prisma.clients.findMany({
      where: { tenant_id: tid, ...filtro },
      select: { id: true, nome: true, whatsapp: true, telefone: true },
      orderBy: { nome: 'asc' },
    })
  }

  const destinatarios: Destinatario[] = []
  const descartados: Descartado[] = []
  const numerosVistos = new Set<string>()

  for (const c of clientes) {
    // `whatsapp` na frente de `telefone`: quando os dois existem e sao
    // diferentes, o primeiro e o que a pessoa cadastrou PARA receber mensagem.
    const numero = normalizarNumero(c.whatsapp) || normalizarNumero(c.telefone)
    if (numero.length < 10) {
      descartados.push({ nome: c.nome, motivo: numero ? 'numero incompleto' : 'sem telefone' })
      continue
    }
    if (numerosVistos.has(numero)) {
      descartados.push({ nome: c.nome, motivo: 'numero repetido, ja incluido' })
      continue
    }
    numerosVistos.add(numero)
    destinatarios.push({ client_id: Number(c.id), nome: c.nome, numero })
  }

  return { destinatarios, descartados }
}

/** `{cliente_nome}` e a unica variavel: e a que muda por destinatario. */
export function montarTexto(modelo: string, nome: string): string {
  return modelo.replace(/\{cliente_nome\}/g, nome)
}

export async function dispararEmMassa(
  tenantId: number,
  usuarioId: number,
  entrada: z.infer<typeof massaSchema>
) {
  const { destinatarios, descartados } = await publicoDoDisparo(tenantId, entrada.publico)

  if (destinatarios.length > TETO_POR_DISPARO) {
    throw errors.unprocessable(
      `${destinatarios.length} destinatários passam do teto de ${TETO_POR_DISPARO} por disparo. ` +
      `Estreite o público — volume atipico faz a operadora bloquear o número.`
    )
  }

  const previa = {
    publico: entrada.publico,
    destinatarios: destinatarios.length,
    descartados: descartados.length,
    // Os primeiros, para conferir a olho antes de confirmar. A lista inteira
    // de 110 nomes nao ajuda a decidir nada.
    amostra: destinatarios.slice(0, 5).map((d) => ({
      nome: d.nome,
      numero: d.numero,
      texto: montarTexto(entrada.mensagem, d.nome),
    })),
    motivos_de_descarte: descartados.slice(0, 20),
  }

  if (!entrada.confirmar) return { ...previa, enfileiradas: 0, confirmado: false }

  if (destinatarios.length === 0) {
    throw errors.unprocessable('Nenhum destinatário com telefone válido neste público.')
  }

  const agora = new Date()
  const { count } = await prisma.whatsapp_queue.createMany({
    data: destinatarios.map((d) => ({
      tenant_id: BigInt(tenantId),
      numero: d.numero,
      cliente_nome: d.nome,
      texto: montarTexto(entrada.mensagem, d.nome),
      status: 'pendente',
      created_at: agora,
    })),
  })

  // QUEM mandou mensagem para a base inteira passou a ficar em
  // `trilha_de_auditoria` desde 25/08/2026 (a rota anota quantos entraram na
  // fila). Este registro continua porque traz o que a trilha nao guarda: os
  // descartados, que sao a explicacao de "por que fulano nao recebeu".
  logger.warn({
    evento: 'whatsapp_massa',
    tenant_id: tenantId,
    usuario_id: usuarioId,
    publico: entrada.publico,
    enfileiradas: count,
    descartados: descartados.length,
  }, 'disparo de WhatsApp em massa enfileirado')

  return { ...previa, enfileiradas: count, confirmado: true }
}
