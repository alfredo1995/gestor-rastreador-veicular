/**
 * Cobrancas — a API do ciclo completo.
 *
 * Emissao, consulta, cancelamento, carne, assinatura e baixa. Nenhuma rota
 * menciona gateway: quem resolve qual esta ativo e `gatewayDoTenant`, e o
 * adaptador traduz. Acrescentar Cora ou Inter nao muda nada aqui.
 *
 * ─── Quem pode o que ──────────────────────────────────────────────────
 *
 * `admin` e `financeiro` emitem e consultam. A BAIXA MANUAL e so do `admin`:
 * ela transforma fatura em paga sem o gateway confirmar, e e o unico caminho
 * pelo qual entra dinheiro que ninguem conferiu de fora.
 */

import { Router } from 'express'
import { z } from 'zod'
import { prisma } from '../../config/database.js'
import { requireAuth } from '../../middleware/auth.js'
import { requireTenant } from '../../middleware/tenant.js'
import { requireProfile } from '../../middleware/profile.js'
import { anotarNaTrilha } from '../../middleware/trilha-de-auditoria.js'
import { success, errors } from '../../core/response.js'
import * as svc from './cobrancas.service.js'
import { registroParaTela } from '../../services/billing/registro.js'
import {
  situacaoDoGateway, gravarCredencialDeCobranca, escolherGateway, testarGatewayDaEmpresa,
  registrarWebhookDaEmpresa,
} from '../../services/billing/credencial-do-tenant.js'

export const cobrancasRouter = Router()
cobrancasRouter.use('/cobrancas', requireAuth, requireTenant, requireProfile('admin', 'financeiro'))

function tid(req: { auth?: { tenantId: number | null } }): bigint {
  if (!req.auth?.tenantId) throw errors.forbidden('Tenant não definido.')
  return BigInt(req.auth.tenantId)
}

const meioSchema = z.enum(['boleto', 'pix', 'cartao', 'indefinido'])
const dataSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use AAAA-MM-DD')

// ────────────────────────────────────────────────────────────
// Situacao do gateway
// ────────────────────────────────────────────────────────────

/**
 * A situacao do gateway como a tela precisa dela.
 *
 * `exercitado` responde a pergunta que `pronto` NAO responde: o adaptador ja
 * falou com a API de verdade alguma vez? Sem ele a tela nao distinguiria o
 * Asaas, que roda em producao ha meses, de um adaptador escrito contra a
 * documentacao e testado so sobre cliente falso. Os dois respondem
 * `pronto: true`, e a diferenca so apareceria na primeira cobranca de um
 * cliente real.
 */
function situacaoParaTela(r: Awaited<ReturnType<typeof svc.gatewayDoTenant>>) {
  const reg = r.registro
  const doRegistro = reg
    ? {
        chave: reg.chave,
        nome: reg.nome,
        capacidades: reg.capacidades,
        exercitado: reg.exercitado,
        observacao: reg.observacao ?? null,
      }
    : { chave: null, nome: null, capacidades: null, exercitado: null, observacao: null }

  return {
    ...doRegistro,
    // `ativo` so tem valor quando o gateway REALMENTE montou. O registro pode
    // existir (a empresa escolheu) sem que haja gateway (falta credencial) —
    // e a tela precisa dessa diferenca para dizer o que fazer.
    ativo: r.gateway ? doRegistro.chave : null,
    pronto: Boolean(r.gateway),
    motivo: r.motivo,
    mensagem: r.mensagem,
    // A lista inteira, inclusive os que ainda nao sairam: a tela mostra o
    // roteiro em vez de deixar o operador procurar uma opcao que nao existe.
    disponiveis: registroParaTela(),
  }
}

/**
 * O que esta empresa consegue fazer agora.
 *
 * A tela le isto para oferecer so o possivel: sem `capacidades`, o operador
 * escolhe "carne", clica, e descobre no erro que o gateway dela nao tem.
 */
cobrancasRouter.get('/cobrancas/gateway', async (req, res, next) => {
  try {
    const tenantId = Number(tid(req))
    const r = await svc.gatewayDoTenant(BigInt(tenantId))
    // Uma forma so, e nao duas rotas: a tela que mostra a situacao e a mesma
    // que configura o gateway, e duas respostas diferentes para a mesma
    // pergunta fariam o `select` nascer em "Nenhum" com um gateway escolhido.
    success(res, { ...(await situacaoDoGateway(tenantId)), ...situacaoParaTela(r) })
  } catch (e) { next(e) }
})

/**
 * A empresa escolhe o proprio gateway e grava a credencial dele.
 *
 * ─── Por que isto e da EMPRESA, e nao da plataforma ───────────────────
 *
 * A conta do gateway e dela: o dinheiro cai na conta dela, a tarifa e paga por
 * ela, e qual banco usar e decisao comercial dela. Ate 11/09/2026 a unica tela
 * que escolhia gateway era a de Empresas, do super_admin — a plataforma
 * decidindo em que banco o cliente recebe.
 *
 * `admin` e nao `financeiro`: trocar o gateway redireciona para onde o dinheiro
 * entra, e credencial errada para a cobranca inteira.
 *
 * Cada campo declarado em `registro.credenciais` e recusado se nao for do
 * gateway escolhido — ver `gravarCredencialDeCobranca`.
 */
const gatewaySchema = z.object({
  // Vazio desliga a cobranca automatica sem apagar a credencial gravada.
  tipo: z.string(),
  credenciais: z.record(z.unknown()).default({}),
})

cobrancasRouter.put('/cobrancas/gateway', requireProfile('admin'), async (req, res, next) => {
  try {
    const tenantId = Number(tid(req))
    const input = gatewaySchema.parse(req.body ?? {})
    await escolherGateway(tenantId, input.tipo)
    const r = input.tipo
      ? await gravarCredencialDeCobranca(tenantId, input.tipo, input.credenciais)
      : { alterados: [] }
    success(res, await situacaoDoGateway(tenantId), r.alterados.length > 0
      ? `Gateway salvo e credencial gravada (${r.alterados.join(', ')}).`
      : 'Gateway salvo. Nenhuma credencial nova — a que estava gravada continua valendo.')
  } catch (e) { next(e) }
})

/** Ver `testarGatewayDaEmpresa` — a regra e o motivo moram no servico. */
cobrancasRouter.post('/cobrancas/gateway/testar', requireProfile('admin'), async (req, res, next) => {
  try {
    success(res, await testarGatewayDaEmpresa(Number(tid(req))))
  } catch (e) { next(e) }
})

/**
 * Cadastra o webhook NO gateway — para quem nao tem painel onde cadastrar.
 *
 * Nao recebe endereco nenhum de proposito: ver `registrarWebhookDaEmpresa`. O
 * corpo da requisicao e ignorado, e isso e a diferenca entre um botao e um
 * caminho para apontar o aviso de pagamento de uma empresa para outra.
 *
 * `admin` pelo mesmo motivo de `PUT /cobrancas/gateway`: e onde o dinheiro
 * entra, e quem recebe o aviso decide quando a fatura vira paga.
 */
cobrancasRouter.post('/cobrancas/gateway/webhook', requireProfile('admin'), async (req, res, next) => {
  try {
    success(res, await registrarWebhookDaEmpresa(Number(tid(req))))
  } catch (e) { next(e) }
})

// ────────────────────────────────────────────────────────────
// Emissao e ciclo
// ────────────────────────────────────────────────────────────

const emitirSchema = z.object({
  meio: meioSchema.default('indefinido'),
  descricao: z.string().max(255).optional(),
  /** `false` emite sem avisar o cliente — util para reemissao tecnica. */
  enviar: z.boolean().default(true),
})

cobrancasRouter.post('/cobrancas/faturas/:id/emitir', async (req, res, next) => {
  try {
    const input = emitirSchema.parse(req.body ?? {})
    const r = await svc.emitir(tid(req), BigInt(Number(req.params.id)), input)

    // A mensagem diz o que REALMENTE aconteceu. "Cobranca emitida" quando o
    // e-mail nao saiu faz o operador achar que o cliente foi avisado.
    const canaisOk = r.envio?.enviados.filter((e) => e.enviado).map((e) => e.canal) ?? []
    const mensagem = r.envio === null
      ? 'Cobrança emitida (envio não solicitado).'
      : canaisOk.length
        ? `Cobrança emitida e enviada por ${canaisOk.join(', ')}.`
        : 'Cobrança emitida, mas NÃO foi enviada ao cliente. Veja os motivos.'

    success(res, r, mensagem)
  } catch (e) { next(e) }
})

cobrancasRouter.post('/cobrancas/faturas/:id/sincronizar', async (req, res, next) => {
  try {
    const r = await svc.sincronizar(tid(req), BigInt(Number(req.params.id)))
    success(res, r, r.mudou ? `Status atualizado para ${r.status}.` : 'Status já estava em dia.')
  } catch (e) { next(e) }
})

cobrancasRouter.post('/cobrancas/faturas/:id/cancelar', async (req, res, next) => {
  try {
    success(res, await svc.cancelar(tid(req), BigInt(Number(req.params.id))), 'Cobrança cancelada.')
  } catch (e) { next(e) }
})

/** Os dados de pagamento de uma fatura — o que a tela e o portal mostram. */
cobrancasRouter.get('/cobrancas/faturas/:id', async (req, res, next) => {
  try {
    const inv = await prisma.invoices.findFirst({
      where: { id: BigInt(Number(req.params.id)), tenant_id: tid(req) },
      select: {
        id: true, valor: true, status: true, vencimento: true, descricao: true,
        provider: true, provider_id: true, meio_pagamento: true,
        link_boleto: true, pdf: true, linha_digitavel: true,
        qr_code: true, pix_qrcode_imagem: true, pix_expira_em: true,
        carne_id: true, parcela: true, total_parcelas: true, data_pagamento: true,
      },
    })
    if (!inv) throw errors.notFound('Fatura não encontrada.')

    success(res, {
      ...inv,
      id: Number(inv.id),
      valor: Number(inv.valor),
      // O nome da coluna e historico: `qr_code` guarda o COPIA-E-COLA, e
      // `pix_qrcode_imagem` guarda a imagem. Na resposta os dois saem com nome
      // que diz o que sao, para a tela nao ter de saber dessa historia.
      pix_copia_cola: inv.qr_code,
      qr_code: undefined,
    })
  } catch (e) { next(e) }
})

// ────────────────────────────────────────────────────────────
// Carne
// ────────────────────────────────────────────────────────────

const carneSchema = z.object({
  client_id: z.coerce.number().int().positive(),
  valor_total: z.coerce.number().positive(),
  parcelas: z.coerce.number().int().min(2).max(60),
  primeiro_vencimento: dataSchema,
  descricao: z.string().min(1).max(200),
  meio: meioSchema.default('boleto'),
})

cobrancasRouter.post('/cobrancas/carnes', async (req, res, next) => {
  try {
    const input = carneSchema.parse(req.body ?? {})
    const r = await svc.criarCarne(tid(req), {
      clientId: BigInt(input.client_id),
      valorTotal: input.valor_total,
      parcelas: input.parcelas,
      primeiroVencimento: new Date(`${input.primeiro_vencimento}T00:00:00Z`),
      descricao: input.descricao,
      meio: input.meio,
    })
    success(
      res, r,
      r.erro_da_primeira
        ? `Carnê criado com ${r.total_parcelas} parcelas, mas a 1ª não foi emitida: ${r.erro_da_primeira}`
        : `Carnê criado com ${r.total_parcelas} parcelas. A 1ª foi emitida e enviada.`,
      201
    )
  } catch (e) { next(e) }
})

/** As parcelas de um carne, em ordem. */
cobrancasRouter.get('/cobrancas/carnes/:carneId', async (req, res, next) => {
  try {
    const parcelas = await prisma.invoices.findMany({
      where: { tenant_id: tid(req), carne_id: req.params.carneId },
      orderBy: { parcela: 'asc' },
      select: {
        id: true, parcela: true, total_parcelas: true, valor: true, status: true,
        vencimento: true, provider_id: true, link_boleto: true, pdf: true,
      },
    })
    if (!parcelas.length) throw errors.notFound('Carnê não encontrado.')

    success(res, {
      carne_id: req.params.carneId,
      total_parcelas: parcelas[0]?.total_parcelas ?? parcelas.length,
      pagas: parcelas.filter((p) => p.status === 'pago').length,
      valor_total: parcelas.reduce((s, p) => s + Number(p.valor), 0),
      parcelas: parcelas.map((p) => ({ ...p, id: Number(p.id), valor: Number(p.valor) })),
    })
  } catch (e) { next(e) }
})

// ────────────────────────────────────────────────────────────
// Baixa manual
// ────────────────────────────────────────────────────────────

const baixaSchema = z.object({
  valor: z.coerce.number().positive(),
  data_pagamento: dataSchema,
  forma_pagamento: z.enum([
    'transferencia', 'pix_direto', 'dinheiro', 'cheque', 'cartao_maquininha',
    'acordo', 'compensacao', 'credito', 'ajuste', 'outro',
  ]),
  // Obrigatoria, e com minimo real. Uma baixa com observacao "ok" e
  // indistinguivel de erro de digitacao seis meses depois — e e exatamente
  // essa a linha que uma auditoria pede para explicar.
  observacao: z.string().min(5, 'Explique o motivo da baixa (mínimo 5 caracteres).').max(2000),
})

cobrancasRouter.post(
  '/cobrancas/faturas/:id/baixa-manual',
  // So `admin`: e o unico caminho pelo qual uma fatura vira paga sem o gateway
  // confirmar. O perfil `financeiro` emite e consulta, mas nao declara
  // recebimento que ninguem conferiu de fora.
  requireProfile('admin'),
  async (req, res, next) => {
    try {
      const usuarioId = req.auth?.userId
      if (!usuarioId) throw errors.forbidden('Usuário não identificado.')

      const input = baixaSchema.parse(req.body ?? {})
      const r = await svc.darBaixaManual(tid(req), BigInt(Number(req.params.id)), {
        valor: input.valor,
        dataPagamento: new Date(`${input.data_pagamento}T12:00:00Z`),
        formaPagamento: input.forma_pagamento,
        observacao: input.observacao,
        usuarioId: BigInt(usuarioId),
      })

      // O valor e a forma nao entram na trilha sozinhos: ela guarda NOME de
      // campo, nunca conteudo (ver middleware/trilha-de-auditoria.ts). Numa
      // baixa manual, porem, o valor E a acao — "deu baixa de quanto" e a
      // primeira pergunta. Aqui nao ha risco: e valor de fatura, nao dado de
      // pessoa nem credencial.
      anotarNaTrilha(req, {
        resumo: `R$ ${input.valor.toFixed(2)} por ${input.forma_pagamento}`,
      })

      const aviso = r.diferenca === 0
        ? ''
        : r.diferenca > 0
          ? ` Atenção: R$ ${r.diferenca.toFixed(2)} A MAIS que o valor da fatura.`
          : ` Atenção: R$ ${Math.abs(r.diferenca).toFixed(2)} A MENOS que o valor da fatura.`

      success(res, r, `Baixa registrada.${aviso}`)
    } catch (e) { next(e) }
  }
)

/** O historico de lancamentos da fatura — o que a auditoria abre. */
cobrancasRouter.get('/cobrancas/faturas/:id/pagamentos', async (req, res, next) => {
  try {
    success(res, await svc.historicoDeBaixas(tid(req), BigInt(Number(req.params.id))))
  } catch (e) { next(e) }
})

// ────────────────────────────────────────────────────────────
// Assinaturas
// ────────────────────────────────────────────────────────────

const assinaturaSchema = z.object({
  client_id: z.coerce.number().int().positive(),
  valor: z.coerce.number().positive(),
  periodicidade: z.enum(['mensal', 'bimestral', 'trimestral', 'semestral', 'anual']).default('mensal'),
  primeiro_vencimento: dataSchema,
  descricao: z.string().min(1).max(200),
  meio: meioSchema.default('boleto'),
})

cobrancasRouter.post('/cobrancas/assinaturas', async (req, res, next) => {
  try {
    const input = assinaturaSchema.parse(req.body ?? {})
    const r = await svc.criarAssinatura(tid(req), {
      clientId: BigInt(input.client_id),
      valor: input.valor,
      periodicidade: input.periodicidade,
      primeiroVencimento: new Date(`${input.primeiro_vencimento}T00:00:00Z`),
      descricao: input.descricao,
      meio: input.meio,
    })
    success(res, r, 'Assinatura criada. O gateway passa a cobrar no ciclo.', 201)
  } catch (e) { next(e) }
})

cobrancasRouter.post('/cobrancas/assinaturas/:id/cancelar', async (req, res, next) => {
  try {
    const r = await svc.cancelarAssinatura(tid(req), BigInt(Number(req.params.id)))
    success(res, r, 'Assinatura cancelada no gateway e no RASTOR.')
  } catch (e) { next(e) }
})

cobrancasRouter.get('/cobrancas/assinaturas', async (req, res, next) => {
  try {
    const linhas = await prisma.subscriptions.findMany({
      where: { tenant_id: tid(req) },
      orderBy: { created_at: 'desc' },
    })
    success(res, linhas.map((a) => ({
      id: Number(a.id),
      client_id: Number(a.client_id),
      valor: Number(a.valor),
      periodo: a.periodo,
      status: a.status,
      proximo_vencimento: a.proximo_vencimento,
      descricao: a.descricao,
      meio_pagamento: a.meio_pagamento,
      provider: a.provider,
      // O id NO gateway sai para a tela poder mandar quem investiga direto ao
      // painel dele — sem ele, conferir uma assinatura exige procurar pelo valor.
      provider_id: a.provider_id,
    })))
  } catch (e) { next(e) }
})
