import { escopoDoVendedor } from '../../core/escopo-do-dono.js'
import type { RequestHandler } from 'express'
import { z } from 'zod'
import * as svc from './clients.service.js'
import { paginationSchema } from '../../utils/pagination.js'
import { success, paginated, errors } from '../../core/response.js'
import { motivoDeDocumentoInvalido } from '../../core/documento.js'
import {
  motivoDeTelefoneInvalido, semTelefoneQueNaoMudou, CAMPOS_DE_TELEFONE,
} from '../../core/telefone.js'
import { exigirUsuarioDoTenant } from '../../core/vinculos.js'
import { veiculoDoCadastroSchema, placaNormalizada, temPlaca } from './veiculo-do-cadastro.js'

/**
 * CPF/CNPJ que fecha a conta — ou vazio.
 *
 * **Vazio passa, de proposito.** Em 31/08/2026, seis dos oito clientes cujo
 * documento impedia a cobranca tinham o campo em BRANCO, e a sincronizacao
 * traz cliente da plataforma sem documento. Exigir o campo faria uma edicao de
 * telefone ser recusada por causa de um dado que ninguem tem a mao — trocaria
 * um problema de cobranca por um de cadastro.
 *
 * O que se combate e o documento PREENCHIDO e errado: ate hoje o campo aceitava
 * qualquer texto de ate vinte caracteres, e a recusa vinha meses depois, do
 * gateway, quando nao ha mais retentativa que resolva. Ver `core/documento.ts`.
 */
const documento = z
  .string()
  .max(20)
  .optional()
  .nullable()
  .superRefine((v, ctx) => {
    const motivo = motivoDeDocumentoInvalido(v)
    if (motivo) ctx.addIssue({ code: z.ZodIssueCode.custom, message: motivo })
  })

/**
 * TELEFONE QUE DISCA — o que o cadastro do cliente recusa, e so isso.
 *
 * O campo aceitava qualquer texto de ate vinte caracteres, e o unico aviso de
 * que o numero nao servia vinha meses depois: a ligacao que nao completa, o
 * `wa.me` dizendo que o numero nao existe, a cobranca mandada para o vazio.
 * Medido no banco de producao em 08/10/2026: 12 clientes com celular de DEZ
 * digitos (numero de antes do nono digito) e 1 com onze digitos sem o 9 na
 * terceira casa (truncado pela mascara antiga, ver `core/telefone.ts`).
 *
 * Recusa SO essas duas formas, que nenhum telefone do Brasil pode ter. Fixo de
 * dez digitos passa, vazio passa, e texto que nao e numero passa: campo de
 * cadastro que recusa o que nao entende perde dado — o mesmo motivo que
 * mantem `cpf_cnpj` vazio valido, logo acima.
 *
 * Diferente do lead, aqui o valor NAO e normalizado: o cliente guarda o
 * telefone mascarado como a tela desenha, e mudar isso mexeria na busca e na
 * comparacao de duplicado desta tela. A conferencia nao depende do formato —
 * ela limpa a mascara antes de contar os digitos.
 */
const telefone = (rotulo: string, soCelular = false) => z
  .string()
  .max(20)
  .optional()
  .nullable()
  .superRefine((v, ctx) => {
    const motivo = motivoDeTelefoneInvalido(v, rotulo, { soCelular })
    if (motivo) ctx.addIssue({ code: z.ZodIssueCode.custom, message: motivo })
  })

const FORMA_PGTO = z.enum(['boleto', 'pix', 'cartao', 'dinheiro', 'cortesia', 'em_teste'])
const PERIODICIDADE = z.enum(['semanal', 'quinzenal', 'mensal', 'bimestral', 'trimestral', 'semestral', 'anual'])

// `forma_pagamento` e `periodicidade` chegam com o valor do banco, o mesmo que
// os seletores exibem — sao enums, e nao texto livre como fabricante ou
// operadora nas outras telas.
const filtrosSchema = z.object({
  search: z.string().optional(),
  status: z.string().optional(),
  tipo_cadastro: z.string().optional(),
  forma_pagamento: z.string().optional(),
  periodicidade: z.string().optional(),
})

const listSchema = paginationSchema.merge(filtrosSchema)

/**
 * Exportado para guarda: `z.object` REMOVE chave desconhecida em vez de
 * recusar, entao um corpo com o nome errado responde 200 e perde o campo em
 * silencio. `config/fixture-que-o-schema-descarta.test.ts` compara o que os
 * roteiros de exercicio mandam com o que ESTE schema aceita — e so da para
 * comparar com ele proprio; uma lista de nomes escrita no teste seria a copia
 * que ja concordou com o erro antes (v6.8.50).
 */
export const createSchema = z.object({
  nome: z.string().min(1).max(255),
  nome_fantasia: z.string().max(255).optional().nullable(),
  cpf_cnpj: documento,
  telefone: telefone('Telefone'),
  // `soCelular`: WhatsApp nao atende em fixo, e e este campo que vira `wa.me`
  // e mensagem da regua. Ver `motivoDeTelefoneInvalido` em `core/telefone.ts`.
  whatsapp: telefone('WhatsApp', true),
  telefone_fixo: telefone('Telefone fixo'),
  contato_emergencia: z.string().max(100).optional().nullable(),
  telefone_emergencia: telefone('Telefone de emergencia'),
  email: z.string().email().max(255).optional().nullable().or(z.literal('').transform(() => null)),
  email_secundario: z.string().email().max(255).optional().nullable().or(z.literal('').transform(() => null)),
  endereco: z.string().max(255).optional().nullable(),
  numero_endereco: z.string().max(20).optional().nullable(),
  complemento: z.string().max(100).optional().nullable(),
  bairro: z.string().max(100).optional().nullable(),
  cidade: z.string().max(100).optional().nullable(),
  estado: z.string().max(2).optional().nullable(),
  cep: z.string().max(10).optional().nullable(),
  pais: z.string().max(50).optional().nullable(),
  referencia: z.string().max(255).optional().nullable(),
  usuario_plataforma: z.string().max(100).optional().nullable(),
  tipo_cadastro: z.enum(['completo', 'ficticio']).optional(),
  forma_pagamento: FORMA_PGTO.optional().nullable(),
  periodicidade: PERIODICIDADE.optional().nullable(),
  valor_mensal: z.coerce.number().nonnegative().optional().nullable(),
  desconto: z.coerce.number().nonnegative().optional().nullable(),
  quant_veiculos: z.coerce.number().int().nonnegative().optional().nullable(),
  vendedor_id: z.coerce.number().int().positive().optional().nullable(),
  modelo_contrato: z.string().max(100).optional().nullable(),
})

/**
 * O corpo de `POST /clients`: o cliente MAIS o que nasce com ele.
 *
 * `veiculo` fica FORA de `createSchema` de proposito, por dois motivos. O
 * primeiro e que `updateSchema` e `createSchema.partial()`: herdado, o PUT
 * passaria a aceitar `veiculo` e a descarta-lo em silencio — a tela diria
 * "salvo" e nenhuma placa seria criada (e o lugar de cadastrar placa de
 * cliente que ja existe e a tela de Veiculos). O segundo e a guarda
 * `config/fixture-que-o-schema-descarta.test.ts`, que compara os roteiros de
 * exercicio com o `.shape` de `createSchema` — ela pergunta sobre os campos
 * do CLIENTE, e um objeto aninhado nao responde essa pergunta.
 */
const cadastroSchema = createSchema.extend({
  veiculo: veiculoDoCadastroSchema.optional().nullable(),
})

const updateSchema = createSchema.partial().extend({
  status: z.enum(['ativo', 'inativo', 'suspenso', 'cancelado', 'inadimplente']).optional(),
})

const PODE_MUDAR_STATUS = new Set(['admin', 'financeiro'])

const destroySchema = z.object({
  motivo_tipo: z.string().min(1).max(50),
  motivo_detalhe: z.string().max(500).optional(),
})

const inactivateSchema = z.object({
  motivo_tipo: z.enum(['inadimplente', 'servicos_cancelados', 'outros']),
  motivo_detalhe: z.string().max(500).optional(),
  status: z.enum(['inativo', 'suspenso', 'cancelado', 'inadimplente']).optional(),
})

const checkDupSchema = z.object({
  field: z.enum(['cpf_cnpj', 'email']),
  value: z.string().optional().default(''),
  exclude_id: z.coerce.number().int().optional(),
})

const noteSchema = z.object({ nota: z.string().min(1) })

function ensureTenant(req: { auth?: { tenantId: number | null; userId: number } }): { tenantId: number; userId: number } {
  if (!req.auth?.tenantId) throw errors.forbidden('Tenant não definido.')
  return { tenantId: req.auth.tenantId, userId: req.auth.userId }
}

/** O recorte do vendedor: so os clientes dele. Ver `core/escopo-do-dono.ts`. */
function doVendedor(req: Parameters<typeof escopoDoVendedor>[0]): { vendedor_id?: bigint } {
  const e = escopoDoVendedor(req)
  return e.restrito && e.dono !== null ? { vendedor_id: e.dono } : {}
}

export const list: RequestHandler = async (req, res, next) => {
  try {
    const { tenantId } = ensureTenant(req)
    const params = listSchema.parse(req.query)
    const result = await svc.list({ tenantId, ...params, ...doVendedor(req) })
    // Este controlador montava o `meta` a mao por causa dos `counts` — que o
    // `paginated` sempre soube receber. A copia ja custou dois defeitos: ficou
    // de fora da correcao do `current_page` (a lista travava na primeira
    // pagina) e depois da inclusao de `from`/`to` (o rotulo virava "- de 111").
    // Usando o helper, a proxima mudanca no envelope alcanca esta rota sozinha.
    paginated(res, result.items, result.total, params.page, params.per_page, {
      counts: result.counts,
    })
  } catch (err) { next(err) }
}

/**
 * Opcoes dos seletores de forma de pagamento e periodicidade, com a contagem
 * de cada uma dentro do recorte atual.
 */
export const facets: RequestHandler = async (req, res, next) => {
  try {
    const { tenantId } = ensureTenant(req)
    const filtros = filtrosSchema.parse(req.query)
    success(res, await svc.facets(tenantId, { ...filtros, ...doVendedor(req) }))
  } catch (err) { next(err) }
}

export const show: RequestHandler = async (req, res, next) => {
  try {
    const { tenantId } = ensureTenant(req)
    const data = await svc.show(Number(req.params.id), tenantId)
    success(res, data)
  } catch (err) { next(err) }
}

export const create: RequestHandler = async (req, res, next) => {
  try {
    const { tenantId, userId } = ensureTenant(req)
    const input = cadastroSchema.parse(req.body)
    // Cliente cadastrado PELO vendedor e venda dele. O formulario nao tem o
    // campo "vendedor" (22/09/2026), entao o cadastro saia sem dono e a venda
    // nao entrava na conta de ninguem — nem no ranking, nem no funil.
    //
    // Desde 26/09/2026 e SEMPRE dele, e nao so quando vinha vazio: o vendedor
    // ve apenas os proprios clientes, entao cadastrar em nome de um colega
    // faria o cliente sumir da tela dele no instante em que salvou.
    if (req.auth?.perfil === 'vendedor') input.vendedor_id = userId
    // `vendedor_id` aponta para `users`, e vinha do corpo sem dono conferido:
    // a listagem resolve o nome por JOIN e viraria oraculo enumeravel.
    await exigirUsuarioDoTenant(input.vendedor_id, tenantId)
    const client = await svc.create(input as Record<string, unknown>, tenantId, userId)
    // A mensagem DIZ que a placa entrou. Sem isso, quem informou o veiculo no
    // formulario nao tem como saber se ele foi criado sem abrir outra tela — e
    // "Cliente criado com sucesso" descreveria metade do que aconteceu.
    const placa = temPlaca(input.veiculo) ? placaNormalizada(input.veiculo?.placa) : ''
    success(
      res,
      client,
      placa
        ? `Cliente criado com sucesso. Veículo ${placa} cadastrado e vinculado a ele.`
        : 'Cliente criado com sucesso.',
      201
    )
  } catch (err) { next(err) }
}

export const update: RequestHandler = async (req, res, next) => {
  try {
    const { tenantId } = ensureTenant(req)
    /*
     * O cadastro que JA TEM telefone fora da regra tem que continuar editavel.
     *
     * A tela reenvia todo campo a cada Salvar, entao o telefone gravado antes
     * da faixa de recusa existir travava a gravacao INTEIRA — nao dava para
     * mudar nem a observacao. Medido em producao em 08/10/2026: 3 clientes da
     * empresa 2, que e cliente de verdade. Ver `semTelefoneQueNaoMudou`.
     *
     * O registro so e lido quando ha um telefone suspeito no corpo: no Salvar
     * normal isto nao custa consulta nenhuma.
     */
    let atual: Awaited<ReturnType<typeof svc.findOrFail>> | null = null
    let corpo = (req.body ?? {}) as Record<string, unknown>
    if (CAMPOS_DE_TELEFONE.some((c) => c in corpo && motivoDeTelefoneInvalido(corpo[c]) !== null)) {
      atual = await svc.findOrFail(Number(req.params.id), tenantId)
      corpo = semTelefoneQueNaoMudou(corpo, atual as unknown as Record<string, unknown>)
    }
    const input = updateSchema.parse(corpo)
    // O vendedor nao passa o cliente dele para outro: a carteira e da gestao.
    if (req.auth?.perfil === 'vendedor') delete (input as Record<string, unknown>).vendedor_id
    await exigirUsuarioDoTenant(input.vendedor_id, tenantId)
    // MUDAR o status pela edicao e do financeiro. Inativar e reativar tem rota
    // propria (admin/financeiro, com motivo e historico); ate 16/09/2026 o
    // vendedor e o supervisor reativavam um inadimplente — ou um cliente
    // excluido — mandando `status: ativo` no PUT, sem historico. A tela sempre
    // reenvia o status atual, entao status IGUAL ao gravado segue aceito.
    if (input.status !== undefined && !PODE_MUDAR_STATUS.has(req.auth?.perfil ?? '')) {
      atual ??= await svc.findOrFail(Number(req.params.id), tenantId)
      if (atual.status !== input.status) {
        throw errors.forbidden('Perfil sem permissão para mudar o status do cliente.')
      }
    }
    const client = await svc.update(Number(req.params.id), tenantId, input as Record<string, unknown>)
    success(res, client, 'Cliente atualizado com sucesso.')
  } catch (err) { next(err) }
}

export const destroy: RequestHandler = async (req, res, next) => {
  try {
    const { tenantId, userId } = ensureTenant(req)
    const input = destroySchema.parse(req.body ?? {})
    await svc.destroy(Number(req.params.id), tenantId, userId, input)
    success(res, null, 'Cliente excluido com sucesso.')
  } catch (err) { next(err) }
}

export const checkDuplicate: RequestHandler = async (req, res, next) => {
  try {
    const { tenantId } = ensureTenant(req)
    const params = checkDupSchema.parse(req.query)
    const exists = await svc.checkDuplicate(tenantId, params.field, params.value, params.exclude_id)
    success(res, { exists })
  } catch (err) { next(err) }
}

export const vehicles: RequestHandler = async (req, res, next) => {
  try {
    const { tenantId } = ensureTenant(req)
    const data = await svc.vehicles(Number(req.params.id), tenantId)
    success(res, data)
  } catch (err) { next(err) }
}

export const inactivate: RequestHandler = async (req, res, next) => {
  try {
    const { tenantId, userId } = ensureTenant(req)
    const input = inactivateSchema.parse(req.body ?? {})
    await svc.inactivate(Number(req.params.id), tenantId, userId, input)
    success(res, null, 'Status do cliente alterado com sucesso.')
  } catch (err) { next(err) }
}

export const reactivate: RequestHandler = async (req, res, next) => {
  try {
    const { tenantId, userId } = ensureTenant(req)
    await svc.reactivate(Number(req.params.id), tenantId, userId)
    success(res, null, 'Cliente reativado com sucesso.')
  } catch (err) { next(err) }
}

export const payments: RequestHandler = async (req, res, next) => {
  try {
    const { tenantId } = ensureTenant(req)
    const data = await svc.payments(Number(req.params.id), tenantId)
    success(res, data)
  } catch (err) { next(err) }
}

export const history: RequestHandler = async (req, res, next) => {
  try {
    const { tenantId } = ensureTenant(req)
    const data = await svc.history(Number(req.params.id), tenantId)
    success(res, data)
  } catch (err) { next(err) }
}

export const tickets: RequestHandler = async (req, res, next) => {
  try {
    const { tenantId } = ensureTenant(req)
    const data = await svc.tickets(Number(req.params.id), tenantId)
    success(res, data)
  } catch (err) { next(err) }
}

export const notesList: RequestHandler = async (req, res, next) => {
  try {
    const { tenantId } = ensureTenant(req)
    const data = await svc.notes(Number(req.params.id), tenantId)
    success(res, data)
  } catch (err) { next(err) }
}

export const noteAdd: RequestHandler = async (req, res, next) => {
  try {
    const { tenantId, userId } = ensureTenant(req)
    const { nota } = noteSchema.parse(req.body ?? {})
    await svc.addNote(Number(req.params.id), tenantId, userId, nota)
    success(res, null, 'Nota adicionada.', 201)
  } catch (err) { next(err) }
}
