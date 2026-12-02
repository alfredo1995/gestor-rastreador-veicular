/**
 * A FATURA QUE O CLIENTE ABRE PELO LINK DA REGUA DE COBRANCA.
 *
 * ─── Por que nao serviu o portal que ja existia ───────────────────────
 * `client-portal.routes.ts` tambem atende em `/portal/*`, mas exige o cabecalho
 * `X-Tenant-Token` — um segredo DA EMPRESA, pensado para o aplicativo de
 * rastreamento guardar. Uma pagina no navegador nao tem onde esconder isso: o
 * token viajaria dentro do JavaScript, visivel para qualquer pessoa que
 * abrisse o "ver codigo-fonte", e valeria para consultar QUALQUER cliente
 * daquela empresa, bastando trocar o CPF no outro cabecalho.
 *
 * Por isso a rota daqui e a terceira do sistema a usar token por REGISTRO —
 * como a assinatura de contrato e a pesquisa de satisfacao. O token e a
 * credencial, ele vale para uma fatura so, e quem o tem e quem recebeu a
 * mensagem.
 *
 * ─── Fatura ja paga NAO e erro ────────────────────────────────────────
 * A segunda via autenticada recusa fatura paga com 422, e ali faz sentido: o
 * aplicativo pediu boleto de algo que nao se deve pagar. Aqui e o contrario. O
 * cliente pagou ontem, a mensagem da regua ainda esta no WhatsApp dele, ele
 * clica — e uma tela de erro faria parecer que o pagamento nao foi
 * reconhecido. Ele responde a pagina, e nao ao estado interno: quem ja pagou
 * ve "esta fatura ja foi paga", com a data.
 *
 * Mesma decisao tomada na pagina de assinatura de contrato em 25/08/2026.
 *
 * ─── O que a resposta NAO traz ────────────────────────────────────────
 * Nem o CPF do cliente, nem a lista das outras faturas dele. O token prova que
 * a pessoa recebeu ESTA cobranca, e nada mais — transformar isso em passe para
 * o financeiro inteiro do cadastro seria dar ao link um poder que ninguem
 * concedeu a ele.
 */

import { Router } from 'express'
import { prisma } from '../../config/database.js'
import { success, errors } from '../../core/response.js'
import { limitarRotaPublica, LIMITES } from '../../middleware/public-rate-limit.js'
import { servicoAsaas } from '../../services/billing/asaas-gateway.js'
import { estaVencida, diasDeAtraso } from '../../core/dates.js'
import { logger } from '../../utils/logger.js'

export const faturaPublicaRouter = Router()
faturaPublicaRouter.use('/portal/fatura', limitarRotaPublica(LIMITES.faturaPublica))

/**
 * Só o primeiro nome.
 *
 * A página é pública para quem tiver o link, e o link circula por WhatsApp —
 * é reencaminhado, aparece em prévia de mensagem, fica no histórico de quem
 * trocou de aparelho. "JOÃO" basta para a pessoa reconhecer que a cobrança é
 * dela; o nome completo não acrescenta nada e vaza mais.
 */
function primeiroNome(nome: string | null): string {
  const limpo = (nome ?? '').trim()
  if (!limpo) return 'Cliente'
  return limpo.split(/\s+/)[0] ?? 'Cliente'
}

/** A fatura, do jeito que o token a identifica. `null` quando o token nao vale. */
async function buscarPeloToken(token: string) {
  return prisma.invoices.findUnique({
    where: { token_publico: token },
    select: {
      id: true, tenant_id: true, client_id: true,
      valor: true, vencimento: true, status: true, descricao: true,
      parcela: true, total_parcelas: true,
      provider: true, provider_id: true,
      link_boleto: true, linha_digitavel: true, pdf: true,
      qr_code: true, pix_qrcode_imagem: true, pix_expira_em: true,
      data_pagamento: true,
    },
  })
}

type FaturaPublica = NonNullable<Awaited<ReturnType<typeof buscarPeloToken>>>

/**
 * Como pagar — so para fatura em aberto.
 *
 * Separado do handler porque e a parte que fala com o mundo de fora (gateway,
 * links) e a que mais cresce quando entra um gateway novo. Deixa-la inline
 * fazia o handler passar de 80 linhas com sete niveis de aninhamento.
 */
async function meiosDePagamento(fatura: FaturaPublica): Promise<Record<string, unknown>> {
  const meios: Record<string, unknown> = {
    link_boleto: fatura.link_boleto,
    linha_digitavel: fatura.linha_digitavel,
    pdf: fatura.pdf,
    // `qr_code` e o COPIA-E-COLA; `pix_qrcode_imagem` e a IMAGEM. Os nomes se
    // parecem e sao coisas diferentes: um se cola no aplicativo do banco, o
    // outro se aponta a camera.
    //
    // A imagem vem em duas formas — base64 puro (Asaas, Mercado Pago) ou data
    // URI inteiro (Efi, em SVG). Quem monta a `<img>` daqui e o
    // `FaturaPublica.jsx`, que pergunta antes de prefixar (`fonteDoQrCode`).
    pix_copia_e_cola: fatura.qr_code,
    pix_imagem: fatura.pix_qrcode_imagem,
    pix_expira_em: fatura.pix_expira_em,
  }

  Object.assign(meios, await doGateway(fatura))

  const link = await prisma.payment_links.findFirst({
    where: { invoice_id: fatura.id, tenant_id: fatura.tenant_id, status: 'ativo' },
    orderBy: { created_at: 'desc' },
    select: { url: true, expires_at: true },
  })
  if (link) {
    meios.link_pagamento = link.url
    meios.link_expira_em = link.expires_at
  }

  return meios
}

/**
 * O que o gateway diz agora, quando ha gateway.
 *
 * Falha aqui NAO derruba a pagina: o que esta gravado localmente ja permite
 * pagar. Cair inteiro porque o gateway demorou seria trocar uma cobranca com
 * dado de ontem por cobranca nenhuma.
 */
async function doGateway(fatura: FaturaPublica): Promise<Record<string, unknown>> {
  if (fatura.provider !== 'asaas' || !fatura.provider_id) return {}
  try {
    const asaas = await servicoAsaas(fatura.tenant_id)
    if (!asaas) return {}
    const cobranca = await asaas.getCharge(fatura.provider_id)
    if (!cobranca.success || !cobranca.data) return {}
    const c = cobranca.data
    const saida: Record<string, unknown> = {}
    if (c.bankSlipUrl) saida.link_boleto = c.bankSlipUrl
    if (c.invoiceUrl) saida.link_pagamento = c.invoiceUrl
    return saida
  } catch (err) {
    logger.warn({ err, fatura: Number(fatura.id) }, 'asaas getCharge falhou na fatura publica')
    return {}
  }
}

/** Vazio e ausente sao a mesma coisa para quem le a tela. */
const ou = (valor: string | null | undefined): string | null => {
  const t = (valor ?? '').trim()
  return t === '' ? null : t
}

interface EmpresaQueCobra {
  empresa_nome: string | null
  nome_fantasia: string | null
  telefone: string | null
  email: string | null
  logo_url: string | null
}

/** Quem esta cobrando. Sem remetente reconhecivel, a pagina parece golpe. */
function quemCobra(empresa: EmpresaQueCobra | null) {
  return {
    // Fantasia primeiro: e o nome pelo qual o cliente conhece a empresa. A
    // razao social so aparece quando nao ha fantasia cadastrada.
    nome: ou(empresa?.nome_fantasia) ?? ou(empresa?.empresa_nome),
    telefone: ou(empresa?.telefone),
    email: ou(empresa?.email),
    logo: ou(empresa?.logo_url),
  }
}

/**
 * Paga, cancelada, vencida — e ha quantos dias.
 *
 * `emAberto` sai DAQUI, e nao de uma segunda lista de status no handler. Duas
 * listas divergem no dia em que um status novo entrar so numa delas, e a
 * divergencia e silenciosa: a pagina renderizaria o ramo "em aberto" sem
 * nenhuma forma de pagar, o que parece defeito e nao explica nada.
 *
 * `estornado` conta como cancelada de propósito para quem le a tela — o
 * dinheiro voltou, nao ha o que pagar. A distincao entre "nunca foi pago" e
 * "foi pago e estornado" importa no relatorio financeiro, e nao aqui.
 */
function situacao(fatura: FaturaPublica) {
  const paga = fatura.status === 'pago'
  const cancelada = fatura.status === 'cancelado' || fatura.status === 'estornado'
  const emAberto = !paga && !cancelada
  return {
    emAberto,
    campos: {
      paga,
      cancelada,
      vencida: emAberto && estaVencida(fatura.vencimento),
      dias_de_atraso: emAberto && fatura.vencimento ? diasDeAtraso(fatura.vencimento) : 0,
    },
  }
}

/** Empresa e cliente, buscados juntos: sao duas consultas independentes. */
async function ladoDaFatura(fatura: FaturaPublica) {
  const [empresa, cliente] = await Promise.all([
    prisma.tenants.findUnique({
      where: { id: fatura.tenant_id },
      select: { empresa_nome: true, nome_fantasia: true, telefone: true, email: true, logo_url: true },
    }),
    fatura.client_id
      ? prisma.clients.findUnique({ where: { id: fatura.client_id }, select: { nome: true } })
      : Promise.resolve(null),
  ])
  return { empresa, cliente }
}

faturaPublicaRouter.get('/portal/fatura/:token', async (req, res, next) => {
  try {
    const token = String(req.params.token ?? '').trim()
    // O mesmo piso do contrato e da pesquisa: recusa antes de ir ao banco o
    // que nem formato de token tem.
    if (!token || token.length < 16) throw errors.badRequest('Link inválido.')

    const fatura = await buscarPeloToken(token)
    // A mesma resposta para token inexistente e para token malformado: dizer
    // "esse existe, mas..." ajudaria quem estivesse tentando adivinhar.
    if (!fatura) throw errors.notFound('Fatura não encontrada.')

    const { empresa, cliente } = await ladoDaFatura(fatura)
    const { emAberto, campos } = situacao(fatura)

    const resposta: Record<string, unknown> = {
      ...campos,
      numero: Number(fatura.id),
      valor: Number(fatura.valor),
      vencimento: fatura.vencimento,
      status: fatura.status,
      data_pagamento: fatura.data_pagamento,
      descricao: fatura.descricao,
      // "3 de 12" quando e parcela de carne — sem isso o cliente ve doze
      // cobrancas do mesmo valor e nao sabe se sao repetidas.
      parcela: fatura.parcela,
      total_parcelas: fatura.total_parcelas,
      cliente_nome: primeiroNome(cliente?.nome ?? null),
      empresa: quemCobra(empresa),
    }

    // Fatura paga ou cancelada nao mostra meio de pagamento. Deixar o PIX na
    // tela de quem ja pagou e convite a pagar duas vezes.
    if (emAberto) Object.assign(resposta, await meiosDePagamento(fatura))

    success(res, resposta)
  } catch (e) { next(e) }
})
