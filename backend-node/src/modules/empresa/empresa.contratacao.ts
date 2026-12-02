/**
 * Minha Conta — o que a empresa contratou, e o que ela ainda nao tem.
 *
 * ─── Por que existe ───────────────────────────────────────────────────
 *
 * A situacao contratada de cada empresa ja era calculada
 * (`precos.service.situacaoDaEmpresa`), mas so o super_admin a via, em
 * `/admin/assinaturas/:id`. O cliente — quem paga — nao tinha como responder
 * "qual e o meu plano, quanto pago, o que esta incluso", e muito menos
 * descobrir que existe Nota Fiscal ou Cobranca Digital para contratar. Modulo
 * que o cliente nao sabe que existe e venda que nunca comeca.
 *
 * A leitura REUSA `situacaoDaEmpresa`, de proposito: e o mesmo numero que o
 * master ve. Duas contas para a mesma pergunta, uma na tela do cliente e outra
 * na do master, e o defeito que este repositorio ja pagou em outros lugares —
 * quem ve a divergencia para de confiar nas duas.
 *
 * ─── "Quero ativar" NAO ativa ─────────────────────────────────────────
 *
 * O botao so avisa o comercial. Ativar mexe em preco, pacote e cobranca — e
 * uma conversa, e quem fecha e o super_admin em `/admin/assinaturas`. Deixar o
 * cliente ativar sozinho criaria cobranca que ninguem combinou.
 *
 * O aviso sai pelo SMTP DA PLATAFORMA (`configDaPlataforma`), e nao pelo da
 * empresa: o e-mail e para a TrackMax. Pelo SMTP da empresa, sairia do dominio
 * dela e, se ela nao tivesse um, nao sairia — justamente o cliente que ainda
 * nao configurou nada e o que mais precisa do comercial.
 */

import nodemailer from 'nodemailer'
import { prisma } from '../../config/database.js'
import { errors, HttpError } from '../../core/response.js'
import { rateLimit, clearRateLimit } from '../../core/security.js'
import { logger } from '../../utils/logger.js'
import { configDaPlataforma } from '../../services/email/email-service.js'
import { situacaoDaEmpresa, type SituacaoDaEmpresa } from '../precos/precos.service.js'
import { MODULO_POR_CHAVE, type ModuloCobravel } from '../precos/precos.catalogo.js'

/** Para onde vai o pedido. Pedido do dono em 26/09/2026. */
export const EMAIL_DO_COMERCIAL = 'comercial@trackmax.com.br'

/**
 * Um pedido por modulo, por empresa, a cada 24h.
 *
 * Sem isso, o cliente ansioso que clica cinco vezes manda cinco e-mails
 * iguais, e o comercial aprende a apagar o assunto sem ler.
 */
const JANELA_DO_PEDIDO = 24 * 60 * 60

export interface ContratacaoDaEmpresa extends SituacaoDaEmpresa {
  empresa: {
    nome: string
    cnpj: string
    status: string
    cliente_desde: string | null
  }
  /** Menor mensalidade de pacote por modulo — o "a partir de" da vitrine. */
  a_partir_de: Record<string, number | null>
  email_do_comercial: string
}

export async function contratacaoDaEmpresa(tenantId: number): Promise<ContratacaoDaEmpresa> {
  const id = BigInt(tenantId)
  const [tenant, situacao, pacotes] = await Promise.all([
    prisma.tenants.findUnique({
      where: { id },
      select: { empresa_nome: true, nome_fantasia: true, cnpj: true, status: true, created_at: true },
    }),
    situacaoDaEmpresa(tenantId),
    prisma.catalogo_pacotes.findMany({
      where: { status: 'ativo' },
      select: { modulo: true, valor_mensal: true },
    }),
  ])
  if (!tenant) throw errors.notFound('Empresa não encontrada.')

  const aPartirDe: Record<string, number | null> = {}
  for (const p of pacotes) {
    const v = Number(p.valor_mensal)
    // Pacote de R$ 0 e franquia gratuita, nao preco: "a partir de R$ 0,00"
    // venderia como gratis o que nao e.
    if (v <= 0) continue
    const atual = aPartirDe[p.modulo]
    if (atual == null || v < atual) aPartirDe[p.modulo] = v
  }

  return {
    ...situacao,
    empresa: {
      nome: tenant.nome_fantasia || tenant.empresa_nome,
      cnpj: tenant.cnpj,
      status: String(tenant.status),
      cliente_desde: tenant.created_at ? tenant.created_at.toISOString() : null,
    },
    a_partir_de: aPartirDe,
    email_do_comercial: EMAIL_DO_COMERCIAL,
  }
}

export interface PedidoDeAtivacao {
  tenantId: number
  modulo: ModuloCobravel
  usuario: { nome: string; email: string; perfil: string }
  mensagem?: string | null
}

/** Escapa texto do usuario antes de entrar no HTML do e-mail. */
function html(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)
}

/**
 * Avisa o comercial. Lanca quando o e-mail NAO saiu.
 *
 * Responder "pedido enviado" sem ter enviado e o pior desfecho possivel: o
 * cliente espera um contato que nunca vem, e a venda morre sem ninguem saber
 * que ela existiu.
 */
export async function pedirAtivacao(p: PedidoDeAtivacao): Promise<{ enviado_para: string }> {
  const def = MODULO_POR_CHAVE.get(p.modulo)
  if (!def) throw errors.unprocessable('Modulo desconhecido.')

  const situacao = await contratacaoDaEmpresa(p.tenantId)
  const modulo = situacao.modulos.find((m) => m.modulo === p.modulo)
  if (modulo?.contratado) throw errors.unprocessable(`${def.nome} já esta ativo na sua conta.`)

  const cfg = configDaPlataforma()
  if (!cfg) {
    logger.error({ tenantId: p.tenantId, modulo: p.modulo }, 'pedido de ativacao sem SMTP da plataforma')
    throw new HttpError(503, `Nao foi possivel enviar agora. Escreva para ${EMAIL_DO_COMERCIAL}.`)
  }

  if (!(await rateLimit('pedido_ativacao', `${p.tenantId}:${p.modulo}`, 1, JANELA_DO_PEDIDO))) {
    throw errors.tooMany('Seu pedido deste modulo já foi enviado hoje. O comercial vai entrar em contato.')
  }

  try {
    await enviarAoComercial(cfg, textoDoPedido(p, def.nome, situacao), p.usuario.email,
      `[RASTOR] ${situacao.empresa.nome} deseja ativar ${def.nome}`)
  } catch (err) {
    logger.error({ err, tenantId: p.tenantId, modulo: p.modulo }, 'pedido de ativacao: e-mail falhou')
    // Libera nova tentativa: o limite e contra pedido repetido, nao contra
    // pedido que nunca chegou.
    await clearRateLimit('pedido_ativacao', `${p.tenantId}:${p.modulo}`)
    throw new HttpError(503, `Nao foi possivel enviar agora. Escreva para ${EMAIL_DO_COMERCIAL}.`)
  }

  logger.info({ tenantId: p.tenantId, modulo: p.modulo }, 'pedido de ativacao enviado ao comercial')
  return { enviado_para: EMAIL_DO_COMERCIAL }
}

/** O corpo do e-mail: tudo que o comercial precisa para ligar sem abrir o painel. */
function textoDoPedido(p: PedidoDeAtivacao, nomeDoModulo: string, situacao: ContratacaoDaEmpresa): string {
  const e = situacao.empresa
  const mensagem = (p.mensagem ?? '').trim()
  const faixa = situacao.plano.faixa ? ` (${situacao.plano.faixa})` : ''
  return [
    `A empresa ${e.nome} deseja ativar o modulo ${nomeDoModulo}.`,
    '',
    `Empresa: ${e.nome} (id ${p.tenantId})`,
    `CNPJ: ${e.cnpj}`,
    `Plano atual: ${situacao.plano.nome ?? 'sem plano'}${faixa}`,
    `Veiculos: ${situacao.veiculos}`,
    '',
    `Pedido feito por: ${p.usuario.nome} <${p.usuario.email}> (${p.usuario.perfil})`,
    ...(mensagem ? ['', 'Mensagem do cliente:', mensagem] : []),
    '',
    'Para ativar: painel do super_admin > Assinaturas desta empresa.',
  ].join('\n')
}

async function enviarAoComercial(
  cfg: NonNullable<ReturnType<typeof configDaPlataforma>>,
  texto: string,
  responderPara: string,
  assunto: string
): Promise<void> {
  const transporte = nodemailer.createTransport({
    host: cfg.host,
    port: cfg.port,
    secure: cfg.secure,
    auth: { user: cfg.user, pass: cfg.pass },
    disableFileAccess: true,
    disableUrlAccess: true,
  })
  await transporte.sendMail({
    from: cfg.from,
    to: EMAIL_DO_COMERCIAL,
    // Responder o e-mail cai direto em quem pediu, sem copiar endereco.
    replyTo: responderPara,
    subject: assunto,
    text: texto,
    html: `<pre style="font-family:Arial,sans-serif;font-size:14px;white-space:pre-wrap">${html(texto)}</pre>`,
  })
}
