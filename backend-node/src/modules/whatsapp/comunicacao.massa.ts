/**
 * Disparo em massa por CANAL — WhatsApp, SMS e e-mail, um ou varios.
 *
 * ─── O que havia ──────────────────────────────────────────────────────
 *
 * O Disparo em Massa so falava WhatsApp (`whatsapp.massa.ts`). SMS em lote
 * existia em outra tela, com a lista de numeros DIGITADA; e-mail em massa nao
 * existia. Em 26/09/2026 o dono pediu escolher o canal no proprio disparo.
 *
 * ─── O que continua valendo, de proposito ─────────────────────────────
 *
 * As quatro decisoes de `whatsapp.massa.ts` valem para os tres canais: previa
 * obrigatoria (sem `confirmar` nada sai), um destino recebe UMA vez por canal,
 * teto por disparo, e quem ficou de fora aparece com o motivo.
 *
 * ─── O que muda por canal ─────────────────────────────────────────────
 *
 *   whatsapp  vai para `whatsapp_queue`; o worker entrega, repete e registra.
 *   sms       nao ha worker de fila: cada envio passa por `enviarSms`, que
 *             grava em `sms_queue` ANTES de chamar o gateway — o historico da
 *             tela de SMS mostra o que saiu e o que falhou.
 *   email     nao ha fila nem historico: cada envio passa por `sendEmail`, e o
 *             resumo vai para o log.
 *
 * SMS e e-mail sao enviados DEPOIS da resposta, em sequencia. Enviar 500 na
 * requisicao a prenderia por minutos e o navegador desistiria no meio — a
 * pessoa clicaria de novo e metade da base receberia duas vezes. O preco e que
 * um reinicio da API no meio interrompe o lote (o SMS ja enviado fica
 * registrado; o que faltou, nao).
 */

import { z } from 'zod'
import { prisma } from '../../config/database.js'
import { errors } from '../../core/response.js'
import { logger } from '../../utils/logger.js'
import { hojeComoDia } from '../../core/dates.js'
import { enviarSms, normalizarNumero, numeroValido, getSmsService } from '../../services/sms/sms-service.js'
import { sendEmail, configuracaoEfetiva } from '../../services/email/email-service.js'
import { servicoDeWhatsAppDoTenant } from '../../workers/fila-whatsapp.js'
import { PUBLICOS, TETO_POR_DISPARO, montarTexto, publicoDoDisparo } from './whatsapp.massa.js'

export const CANAIS = ['whatsapp', 'sms', 'email'] as const
export type Canal = (typeof CANAIS)[number]

export const massaMulticanalSchema = z.object({
  mensagem: z.string().min(5).max(1000),
  publico: z.enum(PUBLICOS).default('ativos'),
  canais: z.array(z.enum(CANAIS)).min(1, 'Escolha ao menos um canal.').default(['whatsapp']),
  /** Obrigatorio quando o e-mail esta entre os canais. */
  assunto: z.string().max(200).optional().nullable(),
  confirmar: z.boolean().default(false),
}).refine((e) => !e.canais.includes('email') || (e.assunto ?? '').trim().length >= 3, {
  message: 'E-mail precisa de assunto (3 caracteres ou mais).', path: ['assunto'],
})

type Entrada = z.infer<typeof massaMulticanalSchema>

interface Alvo { client_id: number; nome: string; destino: string }
interface Descarte { nome: string; motivo: string }

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/** Quem recebe por e-mail, e quem nao — mesmo contrato do publico por telefone. */
async function publicoPorEmail(tenantId: number, publico: Entrada['publico']) {
  // Mesma definicao de publico do WhatsApp (`publicoDoDisparo`), lendo o
  // e-mail em vez do telefone.
  const tid = BigInt(tenantId)
  let clientes: Array<{ id: bigint; nome: string; email: string | null }>
  if (publico === 'com_fatura_vencida') {
    clientes = await prisma.$queryRaw`
      SELECT DISTINCT c.id, c.nome, c.email
      FROM clients c
      JOIN invoices inv ON inv.client_id = c.id AND inv.tenant_id = c.tenant_id
      WHERE c.tenant_id = ${tid}
        AND inv.status = 'pendente' AND inv.vencimento < ${hojeComoDia()}
      ORDER BY c.nome
    `
  } else {
    const filtro = publico === 'ativos' ? { status: 'ativo' } : publico === 'inadimplentes' ? { status: 'inadimplente' } : {}
    clientes = await prisma.clients.findMany({
      where: { tenant_id: tid, ...filtro },
      select: { id: true, nome: true, email: true },
      orderBy: { nome: 'asc' },
    })
  }
  const alvos: Alvo[] = []
  const descartados: Descarte[] = []
  const vistos = new Set<string>()
  for (const c of clientes) {
    const email = String(c.email ?? '').trim().toLowerCase()
    if (!EMAIL.test(email)) { descartados.push({ nome: c.nome, motivo: email ? 'e-mail invalido' : 'sem e-mail' }); continue }
    if (vistos.has(email)) { descartados.push({ nome: c.nome, motivo: 'e-mail repetido, ja incluido' }); continue }
    vistos.add(email)
    alvos.push({ client_id: Number(c.id), nome: c.nome, destino: email })
  }
  return { alvos, descartados }
}

/** Quem recebe por telefone (WhatsApp ou SMS). SMS exige numero que o gateway aceite. */
async function publicoPorTelefone(tenantId: number, publico: Entrada['publico'], canal: 'whatsapp' | 'sms') {
  const { destinatarios, descartados } = await publicoDoDisparo(tenantId, publico)
  const alvos: Alvo[] = []
  const fora: Descarte[] = [...descartados]
  for (const d of destinatarios) {
    if (canal === 'sms' && !numeroValido(normalizarNumero(d.numero))) {
      fora.push({ nome: d.nome, motivo: 'numero que o SMS nao aceita' })
      continue
    }
    alvos.push({ client_id: d.client_id, nome: d.nome, destino: d.numero })
  }
  return { alvos, descartados: fora }
}

/** O canal esta pronto para enviar nesta empresa? */
async function canalConfigurado(tenantId: number, canal: Canal): Promise<boolean> {
  const tid = BigInt(tenantId)
  if (canal === 'whatsapp') return (await servicoDeWhatsAppDoTenant(tid)) !== null
  if (canal === 'sms') return (await getSmsService(tid)) !== null
  return (await configuracaoEfetiva(tid)).cfg !== null
}

export interface PreviaDoCanal {
  canal: Canal
  configurado: boolean
  destinatarios: number
  descartados: number
  amostra: Array<{ nome: string; destino: string; texto: string }>
  motivos_de_descarte: Descarte[]
  enviados?: number
}

type CanalCalculado = PreviaDoCanal & { _alvos: Alvo[] }

/** A previa de UM canal: quem recebe, quem fica de fora, e se ele esta pronto. */
async function calcularCanal(tenantId: number, canal: Canal, entrada: Entrada): Promise<CanalCalculado> {
  const [{ alvos, descartados }, configurado] = await Promise.all([
    canal === 'email' ? publicoPorEmail(tenantId, entrada.publico) : publicoPorTelefone(tenantId, entrada.publico, canal),
    canalConfigurado(tenantId, canal),
  ])
  return {
    canal,
    configurado,
    destinatarios: alvos.length,
    descartados: descartados.length,
    amostra: alvos.slice(0, 5).map((a) => ({ nome: a.nome, destino: a.destino, texto: montarTexto(entrada.mensagem, a.nome) })),
    motivos_de_descarte: descartados.slice(0, 20),
    _alvos: alvos,
  }
}

/** Manda um canal ja conferido. WhatsApp enfileira; SMS e e-mail vao em segundo plano. */
async function enviarCanal(tenantId: number, usuarioId: number, c: CanalCalculado, entrada: Entrada): Promise<PreviaDoCanal> {
  const { _alvos, ...p } = c
  if (c.canal === 'whatsapp') {
    const agora = new Date()
    const { count } = await prisma.whatsapp_queue.createMany({
      data: _alvos.map((a) => ({
        tenant_id: BigInt(tenantId), numero: a.destino, cliente_nome: a.nome,
        texto: montarTexto(entrada.mensagem, a.nome), status: 'pendente', created_at: agora,
      })),
    })
    return { ...p, enviados: count }
  }
  // `enviados` aqui e o que FOI PARA O ENVIO; o resultado de cada um sai no
  // historico (SMS) ou no log (e-mail). Ver o cabecalho.
  void enviarEmSegundoPlano(tenantId, usuarioId, c.canal, _alvos, entrada)
  return { ...p, enviados: _alvos.length }
}

export async function dispararPorCanais(tenantId: number, usuarioId: number, entrada: Entrada) {
  const canais = [...new Set(entrada.canais)]
  const porCanal = await Promise.all(canais.map((canal) => calcularCanal(tenantId, canal, entrada)))

  const acima = porCanal.find((c) => c.destinatarios > TETO_POR_DISPARO)
  if (acima) {
    throw errors.unprocessable(
      `${acima.destinatarios} destinatários no canal ${acima.canal} passam do teto de ${TETO_POR_DISPARO} por disparo. Estreite o público.`
    )
  }

  if (!entrada.confirmar) {
    const canaisPrevia = porCanal.map(({ _alvos, ...p }) => { void _alvos; return p })
    return { publico: entrada.publico, canais: canaisPrevia, confirmado: false, ...doWhatsApp(canaisPrevia) }
  }

  // SMS e e-mail sem configuracao seriam prometer um envio que nao acontece:
  // saem na hora, falham todos, e a pessoa leu "enviado". WhatsApp e outra
  // coisa: vai para a FILA, que espera a configuracao — foi sempre assim.
  const semConfig = porCanal.filter((c) => !c.configurado && c.canal !== 'whatsapp').map((c) => c.canal)
  if (semConfig.length) {
    throw errors.unprocessable(`Canal sem configuração nesta empresa: ${semConfig.join(', ')}. Desmarque ou configure em Integrações.`)
  }
  if (porCanal.every((c) => c.destinatarios === 0)) {
    throw errors.unprocessable('Nenhum destinatário válido nos canais escolhidos.')
  }

  const resultado = await Promise.all(porCanal.map((c) => enviarCanal(tenantId, usuarioId, c, entrada)))
  logger.warn({
    evento: 'disparo_em_massa', tenant_id: tenantId, usuario_id: usuarioId, publico: entrada.publico,
    canais: resultado.map((r) => `${r.canal}:${r.enviados}`).join(' '),
  }, 'disparo em massa confirmado')

  return { publico: entrada.publico, canais: resultado, confirmado: true, ...doWhatsApp(resultado) }
}

/**
 * Os campos do WhatsApp tambem no TOPO da resposta, no formato de antes de
 * 26/09/2026 (`destinatarios`, `amostra` com `numero`, `enfileiradas`...): e o
 * contrato que `whatsapp.massa.test.ts` e qualquer integracao antiga leem.
 */
function doWhatsApp(canais: PreviaDoCanal[]) {
  const w = canais.find((c) => c.canal === 'whatsapp')
  if (!w) return {}
  return {
    destinatarios: w.destinatarios,
    descartados: w.descartados,
    amostra: w.amostra.map((a) => ({ nome: a.nome, numero: a.destino, texto: a.texto })),
    motivos_de_descarte: w.motivos_de_descarte,
    enfileiradas: w.enviados ?? 0,
  }
}

async function enviarEmSegundoPlano(tenantId: number, usuarioId: number, canal: 'sms' | 'email', alvos: Alvo[], entrada: Entrada) {
  const enviarUm = (a: Alvo) => {
    const texto = montarTexto(entrada.mensagem, a.nome)
    return canal === 'sms'
      ? enviarSms(BigInt(tenantId), a.destino, texto, { clientId: BigInt(a.client_id), clienteNome: a.nome })
      : sendEmail(BigInt(tenantId), a.destino, montarTexto(entrada.assunto ?? '', a.nome), texto)
  }
  let ok = 0
  let falhas = 0
  for (const a of alvos) {
    try {
      // Um de cada vez, DE PROPOSITO: 500 chamadas simultaneas ao gateway de
      // SMS ou ao servidor de e-mail sao o volume que faz o provedor recusar
      // ou marcar como spam.
      const r = await enviarUm(a)
      if (r.success) ok++; else falhas++
    } catch (err) {
      falhas++
      logger.error({ err, tenant_id: tenantId, canal }, 'disparo em massa: envio falhou')
    }
  }
  logger.warn({ evento: 'disparo_em_massa_concluido', tenant_id: tenantId, usuario_id: usuarioId, canal, enviados: ok, falhas },
    `disparo em massa por ${canal} concluido`)
}
