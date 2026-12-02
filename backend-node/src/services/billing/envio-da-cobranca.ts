/**
 * Manda a cobranca ao cliente assim que ela e emitida.
 *
 * ─── O que faltava ────────────────────────────────────────────────────
 *
 * A emissao criava a cobranca no gateway, gravava os links na fatura e
 * terminava. NADA saia para o cliente. Quem recebia era so quem entrava no
 * portal — ou quem a regua de cobranca alcancava dias depois, quando a fatura
 * ja estava proxima do vencimento.
 *
 * ─── A regra comercial, no codigo ─────────────────────────────────────
 *
 * E-MAIL SEMPRE, e sem custo. Nao ha o que configurar nem o que cobrar: se a
 * empresa tem SMTP e o cliente tem e-mail, a cobranca sai.
 *
 * SMS e WhatsApp so quando a empresa LIGA e tem a integracao ativa. Os dois
 * tem custo (o WhatsApp e mensalidade do gateway, o SMS e pacote comprado
 * fora), e por isso nao podem sair por padrao — mandar por engano e cobrar por
 * engano.
 *
 * ─── Por que nao derruba a emissao ────────────────────────────────────
 *
 * Falha de envio NAO desfaz a cobranca. Ela existe no gateway, tem link e
 * pode ser paga; o cliente so nao foi avisado ainda. Derrubar a emissao
 * porque o SMTP estava fora deixaria a empresa sem cobranca nenhuma — e a
 * cobranca ja criada no gateway, orfa.
 *
 * O resultado do envio volta junto com a emissao, para a tela dizer o que
 * saiu e o que nao saiu.
 */

import { prisma } from '../../config/database.js'
import { sendEmail } from '../email/email-service.js'
import { enviarSms } from '../sms/sms-service.js'
import { logger } from '../../utils/logger.js'
import { parametros } from '../../modules/empresa/empresa.parametros.js'

export type CanalDeEnvio = 'email' | 'sms' | 'whatsapp'

export interface ResultadoDoCanal {
  canal: CanalDeEnvio
  enviado: boolean
  destino: string | null
  motivo: string | null
}

export interface ResultadoDoEnvio {
  enviados: ResultadoDoCanal[]
  /** Algum canal chegou ao cliente? */
  algumEnviado: boolean
}

export interface CobrancaParaEnviar {
  tenantId: bigint
  invoiceId: bigint
  clienteNome: string
  clienteEmail: string | null
  clienteTelefone: string | null
  valor: number
  vencimento: Date | null
  linkPagamento: string | null
  linhaDigitavel: string | null
  pixCopiaECola: string | null
  empresaNome: string
}

const dinheiro = (v: number) =>
  `R$ ${v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

const dataBr = (d: Date | null) =>
  d ? `${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}/${d.getUTCFullYear()}` : 'a combinar'

// ────────────────────────────────────────────────────────────
// Textos
// ────────────────────────────────────────────────────────────

/**
 * O e-mail traz TUDO — link, linha digitavel e copia-e-cola.
 *
 * SMS e WhatsApp trazem so o link: SMS tem limite de caracteres e um
 * copia-e-cola de 200 sozinho estoura duas mensagens (e duas cobrancas), e
 * numero longo colado em WhatsApp costuma quebrar a linha e virar texto
 * inutil.
 */
function textoCompleto(c: CobrancaParaEnviar): string {
  const linhas = [
    `Olá, ${c.clienteNome}.`,
    '',
    `Sua cobrança de ${dinheiro(c.valor)} vence em ${dataBr(c.vencimento)}.`,
  ]
  if (c.linkPagamento) linhas.push('', `Pagar: ${c.linkPagamento}`)
  if (c.pixCopiaECola) linhas.push('', 'PIX copia e cola:', c.pixCopiaECola)
  if (c.linhaDigitavel) linhas.push('', 'Linha digitável do boleto:', c.linhaDigitavel)
  linhas.push('', c.empresaNome)
  return linhas.join('\n')
}

function textoCurto(c: CobrancaParaEnviar): string {
  const base = `${c.empresaNome}: cobranca de ${dinheiro(c.valor)} vence em ${dataBr(c.vencimento)}.`
  return c.linkPagamento ? `${base} Pague em: ${c.linkPagamento}` : base
}

// ────────────────────────────────────────────────────────────

/**
 * Quais canais esta empresa usa.
 *
 * `enviar_fatura_por` vem do Cadastro da Empresa (grupo Cobranca). O e-mail
 * NAO depende dele: a regra comercial e "e-mail sempre, sem custo", e um
 * parametro que pudesse desligar o unico canal gratuito faria a empresa
 * emitir cobranca que ninguem recebe.
 */
async function canaisDaEmpresa(tenantId: bigint): Promise<Set<CanalDeEnvio>> {
  const canais = new Set<CanalDeEnvio>(['email'])
  try {
    const p = await parametros(Number(tenantId), ['enviar_fatura_por'])
    const escolha = String(p.enviar_fatura_por ?? 'nenhum')
    if (escolha === 'whatsapp' || escolha === 'ambos') canais.add('whatsapp')
    if (escolha === 'sms') canais.add('sms')
  } catch {
    // Parametro ilegivel nao pode impedir o e-mail de sair.
  }
  return canais
}

export async function enviarCobranca(c: CobrancaParaEnviar): Promise<ResultadoDoEnvio> {
  const canais = await canaisDaEmpresa(c.tenantId)
  const enviados: ResultadoDoCanal[] = []

  enviados.push(await porEmail(c, canais))
  if (canais.has('sms')) enviados.push(await porSms(c))
  if (canais.has('whatsapp')) enviados.push(await porWhatsApp(c))

  const resultado = { enviados, algumEnviado: enviados.some((e) => e.enviado) }

  if (!resultado.algumEnviado) {
    // A cobranca existe e pode ser paga; o cliente e que nao foi avisado.
    // Fica no log porque e o unico rastro — a tela mostra o motivo na hora,
    // mas quem for investigar depois precisa achar.
    logger.warn(
      { evento: 'cobranca_sem_envio', invoice_id: Number(c.invoiceId), tenant_id: Number(c.tenantId),
        motivos: enviados.map((e) => `${e.canal}: ${e.motivo}`) },
      'cobranca emitida sem alcancar o cliente por nenhum canal'
    )
  }
  return resultado
}

async function porEmail(c: CobrancaParaEnviar, canais: Set<CanalDeEnvio>): Promise<ResultadoDoCanal> {
  if (!canais.has('email')) return { canal: 'email', enviado: false, destino: null, motivo: 'canal desligado' }
  const para = (c.clienteEmail ?? '').trim()
  if (!para) return { canal: 'email', enviado: false, destino: null, motivo: 'cliente sem e-mail cadastrado' }

  const r = await sendEmail(
    c.tenantId,
    para,
    `Cobrança de ${dinheiro(c.valor)} — vencimento ${dataBr(c.vencimento)}`,
    textoCompleto(c)
  )
  return {
    canal: 'email',
    enviado: r.success,
    destino: para,
    motivo: r.success ? null : (r.error ?? 'falha no envio'),
  }
}

async function porSms(c: CobrancaParaEnviar): Promise<ResultadoDoCanal> {
  const numero = (c.clienteTelefone ?? '').replace(/\D/g, '')
  if (!numero) return { canal: 'sms', enviado: false, destino: null, motivo: 'cliente sem telefone' }

  const r = await enviarSms(c.tenantId, numero, textoCurto(c))
  return {
    canal: 'sms',
    enviado: r.success,
    destino: numero,
    motivo: r.success ? null : (r.error ?? 'falha no envio'),
  }
}

/**
 * WhatsApp entra na FILA, e nao sai direto.
 *
 * A fila (`whatsapp_queue`) ja existe, tem retentativa com backoff e respeita
 * a janela de disparo da empresa. Mandar direto daqui furaria as tres coisas —
 * inclusive a janela, e cobranca chegando as 3h da manha e reclamacao certa.
 */
async function porWhatsApp(c: CobrancaParaEnviar): Promise<ResultadoDoCanal> {
  const numero = (c.clienteTelefone ?? '').replace(/\D/g, '')
  if (!numero) return { canal: 'whatsapp', enviado: false, destino: null, motivo: 'cliente sem telefone' }

  try {
    await prisma.whatsapp_queue.create({
      data: {
        tenant_id: c.tenantId,
        numero,
        cliente_nome: c.clienteNome,
        texto: textoCurto(c),
        status: 'pendente',
        created_at: new Date(),
      },
    })
    return { canal: 'whatsapp', enviado: true, destino: numero, motivo: null }
  } catch (e) {
    const err = e as { message?: string }
    return { canal: 'whatsapp', enviado: false, destino: numero, motivo: err.message ?? 'falha ao enfileirar' }
  }
}
