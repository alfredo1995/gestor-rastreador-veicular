/**
 * Cadastro da Empresa — rotas.
 *
 * Duas portas para o MESMO cadastro:
 *
 *   /empresa       o admin abre a propria empresa (tenant da sessao)
 *   /admin/empresa/:id  o super_admin abre a de qualquer empresa
 *
 * A diferenca esta em QUEM e a empresa e em quais campos podem ser gravados,
 * nunca no formato da resposta — a tela e uma so, e duplicar o formato seria
 * duplicar o lugar onde o defeito pode nascer.
 */

import { Router } from 'express'
import { z } from 'zod'
import { requireAuth } from '../../middleware/auth.js'
import { requireTenant } from '../../middleware/tenant.js'
import { requireProfile } from '../../middleware/profile.js'
import { success, errors } from '../../core/response.js'
import * as svc from './empresa.service.js'
import { usoDoPlano } from './empresa.plano.js'
import { contratacaoDaEmpresa, pedirAtivacao } from './empresa.contratacao.js'
import { ehModuloCobravel, type ModuloCobravel } from '../precos/precos.catalogo.js'
import { CAMPOS, type CampoResolvido } from './empresa.catalogo.js'

export const empresaRouter = Router()
export const empresaAdminRouter = Router()

// ────────────────────────────────────────────────────────────
// Validacao montada a partir do catalogo
// ────────────────────────────────────────────────────────────

/**
 * Uma regra por tipo. Tabela em vez de `switch` porque a lista de tipos e
 * aberta: quando entrar um tipo novo no catalogo, o TypeScript acusa a chave
 * faltando aqui em vez de deixar o campo cair num `default` permissivo.
 */
const VAZIO = z.union([z.literal(''), z.null()])

function comFaixa(base: z.ZodNumber, campo: CampoResolvido): z.ZodNumber {
  let n = base
  if (campo.min !== undefined) n = n.min(campo.min)
  if (campo.max !== undefined) n = n.max(campo.max)
  return n
}

const REGRA_POR_TIPO: Record<CampoResolvido['tipo'], (c: CampoResolvido) => z.ZodTypeAny> = {
  inteiro: (c) => comFaixa(z.coerce.number().int(), c),
  decimal: (c) => comFaixa(z.coerce.number(), c),
  // A tela manda booleano; formularios HTML antigos mandam '1'/'0'.
  booleano: () => z.union([z.boolean(), z.literal('1'), z.literal('0'), z.literal(1), z.literal(0)]),
  selecao: (c) => {
    const valores = (c.opcoes ?? []).map((o) => o.valor)
    return valores.length ? z.enum(valores as [string, ...string[]]) : z.string()
  },
  email: (c) => z.string().email().max(c.tamanho ?? 255),
  data: () => z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use o formato AAAA-MM-DD'),
  hora: () => z.string().regex(/^\d{2}:\d{2}$/, 'Use o formato HH:MM'),
  // `url` e deliberadamente `string`, e nao `z.string().url()`: o operador
  // digita "empresa.com.br" sem esquema o tempo todo, e recusar o cadastro
  // inteiro por causa disso troca um dado util por um campo vazio.
  url: (c) => z.string().max(c.tamanho ?? 255),
  texto_longo: () => z.string().max(20000),
  texto: (c) => z.string().max(c.tamanho ?? 255),
  segredo: (c) => z.string().max(c.tamanho ?? 255),
}

/**
 * Regra de validacao de um campo, deduzida do que ele declara no catalogo.
 *
 * Tudo aceita vazio: a tela envia so a aba aberta, e campo apagado chega como
 * null ou ''. Quem decide se o vazio apaga, e ignorado ou e recusado e o
 * service — segredo em branco nao apaga, coluna NOT NULL recusa.
 */
function regraDoCampo(campo: CampoResolvido): z.ZodTypeAny {
  return z.union([REGRA_POR_TIPO[campo.tipo](campo), VAZIO])
}

const gravarSchema = z.object(
  Object.fromEntries(CAMPOS.map((c) => [c.chave, regraDoCampo(c).optional()]))
).strict()
// `.strict()` para que chave desconhecida seja 422 com o nome dela, e nao um
// salvamento silencioso que "deu certo" sem gravar nada — o que acontecia no
// cadastro antigo: `bairro` e `cep` faltavam no schema de criacao, sumiam sem
// erro e so apareciam ausentes ao reabrir a tela.

function perfil(req: { auth?: { perfil: string } }): string {
  return req.auth?.perfil ?? ''
}

function tenantDaSessao(req: { auth?: { tenantId: number | null } }): number {
  if (!req.auth?.tenantId) throw errors.forbidden('Tenant não definido.')
  return req.auth.tenantId
}

// ────────────────────────────────────────────────────────────
// /empresa — a propria empresa
// ────────────────────────────────────────────────────────────

empresaRouter.use('/empresa', requireAuth, requireTenant, requireProfile('admin', 'financeiro'))

empresaRouter.get('/empresa/catalogo', (req, res) => {
  success(res, svc.catalogoParaTela(perfil(req) === 'super_admin'))
})

empresaRouter.get('/empresa', async (req, res, next) => {
  try {
    success(res, await svc.obter(tenantDaSessao(req)))
  } catch (e) { next(e) }
})

/**
 * Uso do plano: quantas placas cabem, quantas ha, e se passou.
 *
 * Rota PROPRIA, e nao um campo a mais em `GET /empresa`, porque as duas sao
 * chamadas em momentos opostos: o cadastro so abre quando alguem entra em
 * Configuracoes, e este aqui e consultado em TODA carga do painel, para o
 * aviso de estouro. Pendurar isso no cadastro faria cada carga arrastar
 * parametros, settings e a prontidao dos modulos — tudo para ler dois
 * numeros.
 *
 * Fica sob `/empresa` (admin e financeiro) de proposito: sao os dois perfis
 * que podem fazer algo a respeito. Mostrar "aumente seu plano" ao tecnico e
 * pedir uma acao que ele nao tem como tomar.
 */
empresaRouter.get('/empresa/plano', async (req, res, next) => {
  try {
    success(res, await usoDoPlano(tenantDaSessao(req)))
  } catch (e) { next(e) }
})

/**
 * Minha Conta: plano, modulos ativos e os que a empresa ainda nao tem.
 * Ver `empresa.contratacao.ts` — e o MESMO calculo da tela do master.
 */
empresaRouter.get('/empresa/contratacao', async (req, res, next) => {
  try {
    success(res, await contratacaoDaEmpresa(tenantDaSessao(req)))
  } catch (e) { next(e) }
})

const pedidoSchema = z.object({
  modulo: z.custom<ModuloCobravel>(ehModuloCobravel, 'Modulo desconhecido.'),
  mensagem: z.string().max(1000).optional().nullable(),
})

/** "Quero ativar": avisa o comercial por e-mail. Nao ativa nada. */
empresaRouter.post('/empresa/contratacao/interesse', async (req, res, next) => {
  try {
    const entrada = pedidoSchema.parse(req.body ?? {})
    const u = req.auth!.user
    const r = await pedirAtivacao({
      tenantId: tenantDaSessao(req),
      modulo: entrada.modulo,
      usuario: { nome: u.nome, email: u.email, perfil: u.perfil },
      mensagem: entrada.mensagem,
    })
    success(res, r, 'Pedido enviado ao comercial.')
  } catch (e) { next(e) }
})

empresaRouter.put('/empresa', async (req, res, next) => {
  try {
    // `financeiro` le o cadastro (precisa dele para conferir encargo e PIX)
    // mas nao o altera: mudar CNPJ ou foro nao e trabalho do financeiro.
    if (perfil(req) !== 'admin') throw errors.forbidden('Somente o administrador altera o cadastro da empresa.')
    const entrada = gravarSchema.parse(req.body ?? {})
    const r = await svc.gravar(tenantDaSessao(req), entrada, false)
    success(res, { ...r, cadastro: await svc.obter(tenantDaSessao(req)) }, mensagemDaGravacao(r))
  } catch (e) { next(e) }
})

// ────────────────────────────────────────────────────────────
// /admin/empresa/:id — qualquer empresa
// ────────────────────────────────────────────────────────────

empresaAdminRouter.use('/admin/empresa', requireAuth, requireProfile('super_admin'))

empresaAdminRouter.get('/admin/empresa/catalogo', (_req, res) => {
  success(res, svc.catalogoParaTela(true))
})

empresaAdminRouter.get('/admin/empresa/:id', async (req, res, next) => {
  try {
    success(res, await svc.obter(Number(req.params.id)))
  } catch (e) { next(e) }
})

empresaAdminRouter.put('/admin/empresa/:id', async (req, res, next) => {
  try {
    const id = Number(req.params.id)
    const entrada = gravarSchema.parse(req.body ?? {})
    const r = await svc.gravar(id, entrada, true)
    success(res, { ...r, cadastro: await svc.obter(id) }, mensagemDaGravacao(r))
  } catch (e) { next(e) }
})

/**
 * Diz o que REALMENTE foi gravado.
 *
 * "Salvo com sucesso" depois de recusar metade dos campos e a mentira que faz
 * o operador tentar de novo tres vezes antes de abrir chamado.
 */
function mensagemDaGravacao(r: svc.ResultadoDaGravacao): string {
  const partes = [`${r.gravados.length} ${r.gravados.length === 1 ? 'campo salvo' : 'campos salvos'}`]
  if (r.recusados.length) {
    partes.push(`${r.recusados.length} exigem o administrador da plataforma (${r.recusados.join(', ')})`)
  }
  return partes.join('; ') + '.'
}
