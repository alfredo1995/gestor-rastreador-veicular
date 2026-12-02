import { Router, type Response as RespostaExpress } from 'express'
import { z } from 'zod'
import { randomBytes } from 'node:crypto'
import { Prisma } from '@prisma/client'
import { prisma, sql, empty } from '../../config/database.js'
import { requireAuth } from '../../middleware/auth.js'
import { requireTenant } from '../../middleware/tenant.js'
import { requireProfile } from '../../middleware/profile.js'
import { paginationSchema } from '../../utils/pagination.js'
import { success, paginated, errors } from '../../core/response.js'
import { limitarRotaPublica, LIMITES } from '../../middleware/public-rate-limit.js'
import { ipDoCliente } from '../../core/ip-do-cliente.js'
import { conferir, impressaoValida, impressaoDoTexto } from './conferencia-do-contrato.js'
import { contem } from '../../core/busca.js'
import { parametros, variaveisDaEmpresa } from '../empresa/empresa.parametros.js'
import { CAMPOS } from '../empresa/empresa.catalogo.js'
import { VARIAVEIS_DO_DOCUMENTO, valoresDoDocumento } from './contracts.variaveis.js'
import { linkDeAssinatura, linkDeConferencia } from '../../core/url-publica.js'
import { baseDoTenant } from '../../core/dominio-do-tenant.js'
import { abrirOsPelaAssinatura } from './os-da-assinatura.js'
import { assinaturaDesenhada } from './assinatura-desenhada.js'
import {
  enviarLinkAoCliente,
  registrarChegadaDoContrato,
  enviarEmailsDaAssinatura,
  type ContratoParaEntrega,
} from './entrega-do-contrato.js'
import { registrarAto } from '../../observabilidade/atos.js'
import { logger } from '../../utils/logger.js'

/**
 * A linha que a entrega precisa: o contrato, o contato do CLIENTE e o e-mail
 * da EMPRESA, numa consulta so.
 *
 * O join em `clients` carrega `tenant_id` de proposito. A chave estrangeira
 * garante que o cliente existe, e nao de quem ele e — foi assim que oito
 * rotas aceitaram vinculo de outra empresa ate 10/09/2026.
 */
async function linhaParaEntrega(
  contractId: bigint | number,
  tenantId: bigint | number
): Promise<(ContratoParaEntrega & { empresa_email: string | null }) | null> {
  const rows = await prisma.$queryRaw<Array<Record<string, unknown>>>`
    SELECT c.id, c.token, c.client_id, c.expires_at,
           cl.nome     AS client_nome,
           cl.whatsapp AS client_whatsapp,
           cl.telefone AS client_telefone,
           cl.email    AS client_email,
           t.email     AS empresa_email
    FROM contracts c
    LEFT JOIN clients cl ON cl.id = c.client_id AND cl.tenant_id = c.tenant_id
    LEFT JOIN tenants t  ON t.id = c.tenant_id
    WHERE c.id = ${BigInt(contractId)} AND c.tenant_id = ${BigInt(tenantId)}
  `
  const r = rows[0]
  if (!r) return null
  return {
    id: r.id as bigint,
    token: String(r.token ?? ''),
    client_id: (r.client_id as bigint | null) ?? null,
    client_nome: r.client_nome == null ? null : String(r.client_nome),
    client_whatsapp: r.client_whatsapp == null ? null : String(r.client_whatsapp),
    client_telefone: r.client_telefone == null ? null : String(r.client_telefone),
    client_email: r.client_email == null ? null : String(r.client_email),
    expires_at: (r.expires_at as Date | null) ?? null,
    empresa_email: r.empresa_email == null ? null : String(r.empresa_email),
  }
}

// ============================================================
// ROUTES PUBLICAS (/contracts/sign/:token) - sem auth
// ============================================================

export const contractsPublicRouter = Router()
contractsPublicRouter.use('/contracts/sign', limitarRotaPublica(LIMITES.assinaturaContrato))
contractsPublicRouter.use('/contracts/verificar', limitarRotaPublica(LIMITES.conferenciaContrato))

/**
 * GET /contracts/verificar/:impressao — a conferencia publica.
 *
 * ─── Por que publica ──────────────────────────────────────────────────
 * Ela existe para quem NAO tem acesso ao painel: o cliente que recebeu o
 * contrato, o advogado do outro lado, o juiz. Exigir login faria a impressao
 * do rodape continuar sem ter onde ser conferida — que e o buraco que esta
 * rota fecha.
 *
 * ─── ANTES de `/contracts/sign/:token` nao importa, mas a ordem geral sim ──
 * Este router so tem caminhos literais no primeiro segmento (`sign` e
 * `verificar`), entao nao ha `:id` para engolir `verificar`. O router
 * AUTENTICADO, esse sim, tem `/contracts/:id` — e por isso a conferencia mora
 * aqui, e nao la. (No mesmo dia, a rota de tipos de OS foi ao ar depois de um
 * `/:id` e a tela nunca recebeu a lista; ver service-orders.routes.ts.)
 *
 * A resposta e sempre 200, inclusive quando nao confere: 404 diferenciaria
 * "impressao inexistente" de "existe mas nao bate", e isso e informacao sobre
 * documento alheio para quem so tem um hash.
 */
contractsPublicRouter.get('/contracts/verificar/:impressao', async (req, res, next) => {
  try {
    const pedida = String(req.params.impressao ?? '').trim().toLowerCase()
    if (!impressaoValida(pedida)) {
      success(res, conferir(pedida, null), 'Código em formato inválido.')
      return
    }

    // A coluna e INDICE: aponta o candidato. Quem decide e o recalculo dentro
    // de `conferir`. Ver conferencia-do-contrato.ts.
    const linha = await prisma.contracts.findFirst({
      where: { impressao: { startsWith: pedida } },
      select: {
        id: true, conteudo: true, status: true, assinado_em: true,
        assinatura_nome: true, assinatura_cpf: true, tenant_id: true,
      },
    })

    // Sem `tenant_id` no filtro DE PROPOSITO: quem confere nao pertence a
    // empresa nenhuma, e a impressao ja identifica o documento. E o mesmo
    // desenho do token de assinatura, que tambem atravessa empresas.
    const empresa = linha
      ? await prisma.tenants.findUnique({
          where: { id: linha.tenant_id }, select: { empresa_nome: true },
        })
      : null

    const r = conferir(pedida, linha ? { ...linha, empresa_nome: empresa?.empresa_nome ?? null } : null)
    success(res, r, r.confere ? 'Documento confere.' : 'Não foi possível confirmar este código.')
  } catch (e) { next(e) }
})

contractsPublicRouter.get('/contracts/sign/:token', async (req, res, next) => {
  try {
    const rows = await prisma.$queryRaw<Array<Record<string, unknown>>>`
      SELECT c.*, ct.nome AS template_nome, cl.nome AS client_nome, cl.cpf_cnpj,
             t.empresa_nome
      FROM contracts c
      LEFT JOIN contract_templates ct ON ct.id = c.template_id AND ct.tenant_id = c.tenant_id
      LEFT JOIN clients cl ON cl.id = c.client_id AND cl.tenant_id = c.tenant_id
      LEFT JOIN tenants t ON t.id = c.tenant_id
      WHERE c.token = ${req.params.token}
    `
    const contract = rows[0]
    if (!contract) throw errors.notFound('Contrato não encontrado.')

    if (contract.status === 'assinado') {
      /**
       * QUEM VOLTA AO LINK PRECISA VER O PROPRIO NOME.
       *
       * Isto devolvia so `status` e `assinado_em`, e a pagina caia num
       * "Assinatura registrada." sem sujeito — o cliente reabre o link para se
       * certificar de que assinou, e nao encontrava a confirmacao que
       * procurava. Vao junto o nome de quem assinou e a empresa contratada, que
       * e o par que responde "eu assinei com quem?".
       *
       * Nao vaza nada: e o dado DELE, num link que so ele tem, e a assinatura
       * dele proprio. (A pagina PUBLICA de conferencia, essa sim, mascara nome
       * e CPF — la quem consulta pode ser qualquer um.)
       */
      success(res, {
        status: 'assinado',
        assinado_em: contract.assinado_em,
        assinatura_nome: contract.assinatura_nome,
        // O PROPRIO TRACO, na revisita. Quem reabre o link para se certificar
        // de que assinou reconhece a assinatura mais depressa do que le o
        // nome — e ela so existe aqui e no PDF. Nao vaza: e o dado dela
        // mesma, num link que so ela tem. (A pagina publica de CONFERENCIA,
        // essa sim, mascara tudo: la quem consulta pode ser qualquer um.)
        assinatura_imagem: contract.assinatura_imagem,
        client_nome: contract.client_nome,
        empresa: contract.empresa_nome,
        message: 'Este contrato já foi assinado.',
      })
      return
    }

    const expires = contract.expires_at instanceof Date ? contract.expires_at : (contract.expires_at ? new Date(String(contract.expires_at)) : null)
    if (contract.status === 'expirado' || (expires && expires.getTime() < Date.now())) {
      throw new (await import('../../core/response.js')).HttpError(410, 'Este contrato expirou.')
    }
    if (contract.status === 'cancelado') {
      throw new (await import('../../core/response.js')).HttpError(410, 'Este contrato foi cancelado.')
    }

    success(res, {
      contract_id: Number(contract.id),
      empresa: contract.empresa_nome,
      template: contract.template_nome,
      client_nome: contract.client_nome,
      client_cpf: contract.cpf_cnpj,
      conteudo: contract.conteudo,
      status: contract.status,
      expires_at: contract.expires_at,
    })
  } catch (e) { next(e) }
})

const signSchema = z.object({
  nome: z.string().min(1).max(255),
  cpf: z.string().min(1).max(20),
  /**
   * O traco desenhado no quadro da pagina, em PNG.
   *
   * `unknown` aqui, e nao `z.string()`: quem confere e
   * `assinaturaDesenhada()`, que e uma barreira de seguranca com cinco
   * decisoes dentro (tipo, base64, bytes magicos, teto e piso). Um
   * `z.string().max(...)` nesta linha pareceria validacao suficiente e deixaria
   * passar `data:image/svg+xml` — que carrega `<script>` e roda na origem do
   * painel toda vez que alguem abrisse o contrato.
   *
   * OPCIONAL de proposito. Ver `assinatura-desenhada.ts`.
   */
  assinatura_imagem: z.unknown().optional(),
})

contractsPublicRouter.post('/contracts/sign/:token', async (req, res, next) => {
  try {
    const contract = await prisma.contracts.findFirst({ where: { token: req.params.token } })
    if (!contract) throw errors.notFound('Contrato não encontrado.')
    if (contract.status === 'assinado') throw errors.unprocessable('Este contrato já foi assinado.')
    if (contract.status !== 'pendente') throw errors.unprocessable('Este contrato não pode ser assinado.')
    if (contract.expires_at && contract.expires_at.getTime() < Date.now()) {
      await prisma.contracts.update({
        where: { id: contract.id },
        data: { status: 'expirado', updated_at: new Date() },
      })
      throw new (await import('../../core/response.js')).HttpError(410, 'Este contrato expirou.')
    }

    const input = signSchema.parse(req.body)
    // ANTES do UPDATE, e nao depois: imagem recusada com o contrato ja gravado
    // como assinado deixaria o aceite valendo e o traco de fora, sem que a
    // pessoa pudesse refazer — o link nao aceita segunda assinatura.
    const traco = assinaturaDesenhada(input.assinatura_imagem)
    const ip = ipDoCliente(req)

    // Condicional ao status `pendente`, e nao por id so. A conferencia acima e
    // uma leitura; duas requisicoes simultaneas passavam as duas por ela, a
    // segunda sobrescrevia nome, CPF e IP de quem assinou (a prova juridica) e
    // cada uma abria a sua ordem de instalacao. Com a condicao no UPDATE, so
    // uma grava — a outra ve `count = 0` e recebe a mesma resposta de
    // contrato ja assinado.
    const gravou = await prisma.contracts.updateMany({
      where: { id: contract.id, status: 'pendente' },
      data: {
        status: 'assinado',
        assinado_em: new Date(),
        assinatura_ip: ip,
        assinatura_nome: input.nome,
        assinatura_cpf: input.cpf,
        assinatura_imagem: traco,
        updated_at: new Date(),
      },
    })
    if (gravou.count !== 1) throw errors.unprocessable('Este contrato já foi assinado.')

    // A ASSINATURA ABRE A ORDEM DE INSTALACAO — a Ruptura 2 da vistoria de
    // 26/08/2026. Ate aqui o aceite era gravado e nada acontecia depois: a
    // etapa seguinte do fluxo dependia de alguem lembrar de abrir a ordem a
    // mao. Nao lanca, por desenho: quem esta do outro lado e o cliente final,
    // e a assinatura, que e o ato juridico, ja esta gravada. Ver
    // `os-da-assinatura.ts`.
    const ordem = await abrirOsPelaAssinatura(Number(contract.tenant_id), {
      id: contract.id,
      client_id: contract.client_id,
    })

    /**
     * O AVISO DOS DOIS LADOS — a outra metade da Ruptura 2.
     *
     * A assinatura abria a ordem e nao avisava ninguem: a empresa so descobria
     * entrando em Contratos emitidos, e o cliente ficava sem a via a menos que
     * guardasse o link. Contrato assinado as 23h de sabado esperava alguem
     * lembrar de olhar.
     *
     * Aqui ficam so as escritas no banco LOCAL (alerta no painel + via do
     * cliente na fila), que sao rapidas e sao o registro duravel. Os e-mails
     * saem depois da resposta — ver `enviarEmailsDaAssinatura`.
     */
    const paraEntrega = await linhaParaEntrega(contract.id, contract.tenant_id).catch(() => null)
    if (paraEntrega) {
      await registrarChegadaDoContrato(Number(contract.tenant_id), paraEntrega, input.nome)
    }

    success(res, {
      contract_id: Number(contract.id),
      status: 'assinado',
      // O INSTANTE, e nao um texto ja formatado.
      //
      // Isto devolvia `"2026-09-08 18:04:29"` — sem fuso. A pagina publica o
      // exibia cru, e o cliente lia a assinatura dele **tres horas no futuro**;
      // a pagina de conferencia, que recebe o instante de verdade, mostrava
      // 15:04 para o MESMO contrato. Duas telas que a pessoa abre com minutos
      // de diferenca discordando sobre quando ela assinou.
      //
      // E a mesma linha da tela recebe os dois: o GET (Prisma, ISO com `Z`) na
      // revisita, e esta resposta na assinatura recem-feita. Um formato so, e
      // quem formata e quem sabe o fuso de quem le.
      assinado_em: new Date().toISOString(),
      // Volta na resposta para a pagina publica poder dizer ao cliente que a
      // instalacao ja foi encaminhada. Sem isso ele assina e fica sem saber o
      // que acontece a seguir, que era exatamente a sensacao de antes.
      ordem_de_servico: ordem,
    }, 'Contrato assinado com sucesso.')

    /**
     * Os e-mails saem AQUI, com a resposta ja entregue.
     *
     * `void` de proposito, e com `catch` proprio: SMTP e chamada de rede que
     * pode travar, e quem esta esperando na outra ponta e o cliente que acabou
     * de apertar "Assinar contrato". Fazer ele aguardar o servidor de e-mail
     * da empresa transformaria uma assinatura gravada com sucesso na
     * aparencia de falha. Promessa sem `catch` aqui derrubaria o processo.
     */
    if (paraEntrega) {
      void enviarEmailsDaAssinatura(
        Number(contract.tenant_id),
        paraEntrega,
        input.nome,
        paraEntrega.empresa_email
      ).catch((e: unknown) => {
        logger.warn(
          {
            evento: 'emails_da_assinatura_falharam',
            tenant_id: String(contract.tenant_id),
            contrato_id: String(contract.id),
            erro: e instanceof Error ? e.message : String(e),
          },
          'contrato assinado, mas os e-mails de aviso nao sairam'
        )
      })
    }
  } catch (e) { next(e) }
})

// ============================================================
// ROUTES PROTEGIDAS (admin) - templates + generate + signed + send-whatsapp
// ============================================================

export const contractsRouter = Router()
contractsRouter.use('/contracts', requireAuth, requireTenant, requireProfile('admin'))

const listSchema = paginationSchema.extend({ search: z.string().optional() })
const createSchema = z.object({
  nome: z.string().min(1).max(255),
  referencia: z.string().max(50).optional().nullable(),
  conteudo: z.string().min(1),
})
const updateSchema = createSchema.partial()
const generateSchema = z.object({ client_id: z.coerce.number().int().positive() })
const signedQuery = paginationSchema.extend({ status: z.string().optional() })
/**
 * Os dois destinos do botao unico. AMBOS opcionais: vazio significa "usa o
 * cadastro", que e o caso normal e o motivo de o botao existir. Preencher e a
 * excecao — quem assina as vezes e outra pessoa da empresa do cliente.
 */
const enviarSchema = z.object({
  telefone: z.string().optional().nullable(),
  email: z.string().optional().nullable(),
})

const sendWhatsAppSchema = z.object({
  telefone: z.string().optional().nullable(),
  /**
   * ACEITO E IGNORADO, de proposito.
   *
   * O dominio do link nunca deveria ter vindo do corpo da requisicao: e ele
   * que decide para qual sistema o CLIENTE FINAL vai. Agora sai de `APP_URL`,
   * como os outros tres links publicos.
   *
   * O campo continua no schema para nao devolver 422 a uma integracao antiga
   * que ainda o mande — recusar quebraria o envio inteiro por um campo que
   * agora nao muda nada.
   */
  base_url: z.string().optional().nullable(),
})

function tid(req: { auth?: { tenantId: number | null } }): number {
  if (!req.auth?.tenantId) throw errors.forbidden('Tenant não definido.')
  return req.auth.tenantId
}

/**
 * As variaveis que a geracao entrega, para a tela listar, validar e
 * pre-visualizar — as TRES a partir desta resposta.
 *
 * Existe porque o painel mantinha uma lista propria, escrita a mao, que ficou
 * parada em 21 chaves enquanto a geracao passava de 100. O efeito nao era so
 * ruido: o `Analisar` acusava 13 variaveis "invalidas" no contrato PADRAO do
 * sistema, e o `Visualizar` mostrava `{multa_atraso}` cru — as duas mandando
 * a pessoa consertar um documento que estava certo.
 *
 * As de empresa saem com o VALOR REAL da empresa como exemplo, e nao com um
 * inventado: e o proprio cadastro de quem esta olhando, e ver o proprio CNPJ
 * no lugar certo e o que prova que a secao esta preenchida. Campo em branco
 * sai em branco de proposito — e assim que ele vai sair no contrato, e
 * esconder isso atras de um exemplo bonito e o que faz alguem descobrir a
 * lacuna depois da assinatura.
 *
 * ANTES de `/contracts/:id`, senao o Express casa "variaveis" como um id.
 */
contractsRouter.get('/contracts/variaveis', async (req, res, next) => {
  try {
    const tenantId = tid(req)
    const daEmpresa = await variaveisDaEmpresa(tenantId)

    // O rotulo de cada chave sai do catalogo do Cadastro da Empresa. Os
    // apelidos (`{empresa_cnpj}`, `{foro}`) nao estao la — eles ganham um
    // rotulo legivel derivado da propria chave, que e melhor que nao aparecer.
    const rotulos = new Map(CAMPOS.map((c) => [c.chave, c.rotulo]))
    const legivel = (chave: string) =>
      rotulos.get(chave) ??
      chave.replace(/^empresa_/, '').replace(/_/g, ' ').replace(/^./, (m) => m.toUpperCase())

    const empresa = Object.entries(daEmpresa)
      .map(([marcador, valor]) => {
        const chave = marcador.slice(1, -1)
        return { chave, rotulo: legivel(chave), exemplo: valor }
      })
      .sort((a, b) => a.rotulo.localeCompare(b.rotulo, 'pt-BR'))

    return success(res, {
      grupos: [
        ...VARIAVEIS_DO_DOCUMENTO.map((g) => ({
          grupo: g.grupo,
          variaveis: g.variaveis.map(({ chave, rotulo, exemplo }) => ({ chave, rotulo, exemplo })),
        })),
        { grupo: 'Empresa', variaveis: empresa },
      ],
    })
  } catch (e) { next(e) }
})

// signed ANTES de :id
contractsRouter.get('/contracts/signed', async (req, res, next) => {
  try {
    const tenantId = tid(req)
    const params = signedQuery.parse(req.query)

    const where: Prisma.contractsWhereInput = { tenant_id: BigInt(tenantId) }
    if (params.status) where.status = params.status

    const [total, items] = await prisma.$transaction([
      prisma.contracts.count({ where }),
      prisma.$queryRaw`
        SELECT c.id, c.template_id, c.client_id, c.token, c.status,
               c.assinado_em, c.assinatura_nome, c.expires_at, c.created_at,
               cl.nome AS client_nome, ct.nome AS template_nome
        FROM contracts c
        LEFT JOIN clients cl ON cl.id = c.client_id AND cl.tenant_id = c.tenant_id
        LEFT JOIN contract_templates ct ON ct.id = c.template_id AND ct.tenant_id = c.tenant_id
        WHERE c.tenant_id = ${BigInt(tenantId)}
          ${params.status ? sql`AND c.status = ${params.status}` : empty}
        ORDER BY c.created_at DESC
        LIMIT ${params.per_page} OFFSET ${(params.page - 1) * params.per_page}
      `,
    ])
    paginated(res, items as unknown[], total, params.page, params.per_page)
  } catch (e) { next(e) }
})

// CRUD templates
contractsRouter.get('/contracts', async (req, res, next) => {
  try {
    const tenantId = tid(req)
    const params = listSchema.parse(req.query)
    const where: Prisma.contract_templatesWhereInput = { tenant_id: BigInt(tenantId) }
    if (params.search) {
      where.OR = [
        { nome: contem(params.search) },
        { referencia: contem(params.search) },
      ]
    }
    const [total, items] = await prisma.$transaction([
      prisma.contract_templates.count({ where }),
      prisma.contract_templates.findMany({
        where, orderBy: { nome: 'asc' },
        skip: (params.page - 1) * params.per_page, take: params.per_page,
      }),
    ])
    paginated(res, items, total, params.page, params.per_page)
  } catch (e) { next(e) }
})

contractsRouter.post('/contracts', async (req, res, next) => {
  try {
    const input = createSchema.parse(req.body)
    const item = await prisma.contract_templates.create({
      data: {
        tenant_id: BigInt(tid(req)),
        nome: input.nome,
        referencia: input.referencia ?? null,
        conteudo: input.conteudo,
        created_at: new Date(),
        updated_at: new Date(),
      },
    })
    success(res, item, 'Modelo de contrato criado.', 201)
  } catch (e) { next(e) }
})

contractsRouter.get('/contracts/:id', async (req, res, next) => {
  try {
    const item = await prisma.contract_templates.findFirst({
      where: { id: BigInt(Number(req.params.id)), tenant_id: BigInt(tid(req)) },
    })
    if (!item) throw errors.notFound('Modelo não encontrado.')
    success(res, item)
  } catch (e) { next(e) }
})

contractsRouter.put('/contracts/:id', async (req, res, next) => {
  try {
    const tenantId = tid(req)
    const id = BigInt(Number(req.params.id))
    const exists = await prisma.contract_templates.findFirst({ where: { id, tenant_id: BigInt(tenantId) }, select: { id: true } })
    if (!exists) throw errors.notFound('Modelo não encontrado.')

    const input = updateSchema.parse(req.body ?? {})
    const data: Prisma.contract_templatesUncheckedUpdateInput = { updated_at: new Date() }
    if (input.nome !== undefined) data.nome = input.nome
    if (input.referencia !== undefined) data.referencia = input.referencia
    if (input.conteudo !== undefined) data.conteudo = input.conteudo
    const item = await prisma.contract_templates.update({ where: { id }, data })
    success(res, item, 'Modelo atualizado.')
  } catch (e) { next(e) }
})

contractsRouter.delete('/contracts/:id', async (req, res, next) => {
  try {
    const tenantId = tid(req)
    const id = BigInt(Number(req.params.id))
    const exists = await prisma.contract_templates.findFirst({ where: { id, tenant_id: BigInt(tenantId) }, select: { id: true } })
    if (!exists) throw errors.notFound('Modelo não encontrado.')
    await prisma.contract_templates.delete({ where: { id } })
    success(res, null, 'Modelo removido.')
  } catch (e) { next(e) }
})

// POST /contracts/:id/generate
contractsRouter.post('/contracts/:id/generate', async (req, res, next) => {
  try {
    const tenantId = tid(req)
    const templateId = Number(req.params.id)
    const input = generateSchema.parse(req.body)

    const template = await prisma.contract_templates.findFirst({
      where: { id: BigInt(templateId), tenant_id: BigInt(tenantId) },
    })
    if (!template) throw errors.notFound('Modelo não encontrado.')

    const client = await prisma.clients.findFirst({
      where: { id: BigInt(input.client_id), tenant_id: BigInt(tenantId) },
    })
    if (!client) throw errors.notFound('Cliente não encontrado.')

    const vehicle = await prisma.vehicles.findFirst({
      where: { client_id: BigInt(input.client_id), tenant_id: BigInt(tenantId), status: 'ativo' },
      orderBy: { id: 'asc' },
    })

    /**
     * O PRECO DO CONTRATO SAI DO PLANO DA PLACA, E SO DEPOIS DO CLIENTE.
     *
     * `{valor_mensal}` lia `clients.valor_mensal` e mais nada. Desde a v6.8.29 o
     * preco vive em `plan_vehicle` — e uma empresa que siga o caminho
     * recomendado (plano por placa) deixa `clients.valor_mensal` vazio.
     *
     * O resultado, medido em 08/09/2026 no primeiro contrato gerado: o cliente
     * assinaria um documento dizendo **"Mensalidade de R$ 0,00"**. Nao ha erro
     * em lugar nenhum — o campo esta vazio, e vazio virava zero.
     *
     * A ordem e a mesma que `faturas-recorrentes` usa para cobrar: o plano da
     * placa manda, e o valor do cliente e o retorno para quem ainda nao migrou.
     * Contrato e fatura discordando sobre o preco e a briga que ninguem quer.
     */
    const planoDaPlaca = vehicle
      ? await prisma.plan_vehicle.findFirst({
          where: { vehicle_id: vehicle.id, tenant_id: BigInt(tenantId) },
          select: { plan_id: true },
        })
      : null

    // Em duas consultas porque `plan_vehicle` nao declara relacao para `plans`
    // no schema — o vinculo e por id, e o codigo do projeto le assim.
    const plano = planoDaPlaca
      ? await prisma.plans.findFirst({
          where: { id: planoDaPlaca.plan_id, tenant_id: BigInt(tenantId) },
          select: { valor: true },
        })
      : null

    const mensalidade = Number(plano?.valor ?? client.valor_mensal ?? 0)

    // Dados da empresa e clausulas parametrizaveis vem do Cadastro da Empresa.
    //
    // Antes, o contrato conhecia da empresa exatamente DOIS campos, lidos de
    // `tenants`: nome e CNPJ. Endereco, inscricoes, responsavel e foro nao
    // entravam, e quem preenchia a secao "Minha Empresa" da tela de
    // Configuracoes gravava em `tenant_settings.empresa_*` — outra tabela, que
    // esta geracao nunca leu. Corrigir o CNPJ na tela nao mudava o CNPJ do
    // contrato, e nada avisava.
    const varsEmpresa = await variaveisDaEmpresa(tenantId)

    const vars: Record<string, string> = {
      // Cliente, veiculo e data saem do MESMO catalogo que a tela lista em
      // `GET /contracts/variaveis`. Eram literais aqui, e o painel mantinha
      // uma copia a mao que ficou parada em 21 chaves enquanto a geracao
      // crescia — ver o cabecalho de `contracts.variaveis.ts`.
      ...valoresDoDocumento({
        cliente: client,
        veiculo: vehicle,
        mensalidade,
        hoje: new Date(),
      }),
      // Por ultimo para que um dado da empresa nunca seja sobrescrito por
      // homonimo do cliente ou do veiculo.
      ...varsEmpresa,
    }

    let conteudo = template.conteudo
    for (const [k, v] of Object.entries(vars)) {
      conteudo = conteudo.split(k).join(v)
    }

    const token = randomBytes(32).toString('hex')
    // Validade do link de assinatura: era 30 dias escritos aqui, iguais para
    // toda empresa. Quem vende contrato que o cliente assina no ato quer um
    // link curto; quem depende de despachante quer mais folga. Agora e
    // parametro do cadastro, com 30 dias de padrao.
    const { validade_link_assinatura_dias: diasDeValidade } =
      await parametros(tenantId, ['validade_link_assinatura_dias'])
    const expiresAt = new Date(Date.now() + Number(diasDeValidade) * 24 * 60 * 60 * 1000)

    const contract = await prisma.contracts.create({
      data: {
        tenant_id: BigInt(tenantId),
        template_id: template.id,
        client_id: BigInt(input.client_id),
        conteudo,
        // Gravada aqui porque e aqui que o texto congela. Nao e a verdade, e o
        // indice por onde a conferencia publica acha o candidato — ela
        // recalcula antes de confirmar. Ver conferencia-do-contrato.ts.
        impressao: impressaoDoTexto(conteudo),
        token,
        status: 'pendente',
        expires_at: expiresAt,
        created_at: new Date(),
        updated_at: new Date(),
      },
    })

    success(res, {
      contract_id: Number(contract.id),
      template_id: templateId,
      template_nome: template.nome,
      client_id: input.client_id,
      client_nome: client.nome,
      token,
      // URL completa, da pagina do painel — nao o caminho da API. Quem le esta
      // resposta copia e manda para o cliente. Ver core/url-publica.ts.
      sign_url: linkDeAssinatura(token, await baseDoTenant(tenantId)),
      expires_at: expiresAt,
      conteudo,
    })
  } catch (e) { next(e) }
})

/**
 * O texto que o cliente recebe com o link de assinatura.
 *
 * Fora do handler para ele continuar sendo so o FLUXO — achar o contrato,
 * decidir o telefone, enfileirar, registrar. Aqui tambem fica obvio o que a
 * mensagem NAO diz: nada sobre o conteudo do contrato, e nenhuma forma de
 * pagamento (ver v6.8.32, em que duas mensagens da regua prometiam um PIX que
 * a conta do gateway recusava).
 */
function mensagemDeAssinatura(contract: Record<string, unknown>, signUrl: string): string {
  const expiraEm = contract.expires_at
    ? new Date(String(contract.expires_at)).toLocaleDateString('pt-BR')
    : '?'
  return (
    `Ola ${contract.client_nome ?? ''}!\n\n` +
    `Seu contrato esta disponivel para assinatura digital.\n` +
    `Acesse o link abaixo para visualizar e assinar:\n\n` +
    `${signUrl}\n\n` +
    `O link expira em ${expiraEm}.`
  )
}

/**
 * CANCELAR UM CONTRATO ENVIADO.
 *
 * O contrato so tinha caminho de ida. Gerado e enviado, ficava `pendente` para
 * sempre, e o link de assinatura seguia VIVO: negocio perdido, cliente que
 * desistiu, contrato enviado por engano ou com o valor errado — em todos, quem
 * tivesse o token ainda podia assinar, e a assinatura valeria. O unico
 * encerramento existente era a expiracao, que depende do relogio e nao de uma
 * decisao.
 *
 * A metade que LE ja estava pronta: `GET /contracts/sign/:token` responde 410
 * "Este contrato foi cancelado" desde sempre. Faltava quem gravasse o status —
 * o `DELETE /contracts/:id` deste arquivo apaga MODELO, nao contrato.
 *
 * ─── Por que so `pendente`, e condicional no banco ───────────────────
 *
 * Contrato ASSINADO nao se cancela por aqui: a assinatura e um fato, com IP,
 * momento e impressao conferivel na pagina publica. Desfazer isso e distrato,
 * que e outro documento — e apagaria a prova que a conferencia publica
 * promete. `updateMany` com o status na clausula resolve a corrida entre
 * cancelar e assinar no mesmo instante: quem chegar segundo nao muda nada, e
 * `count === 0` diz isso em voz alta em vez de fingir sucesso.
 *
 * So admin, e com motivo, como a reabertura de OS — o motivo vai para a mesma
 * tabela que a tela de Auditoria le.
 */
const cancelarSchema = z.object({
  motivo: z.string().min(3).max(500),
})

contractsRouter.post('/contracts/:id/cancelar', requireProfile('admin'), async (req, res, next) => {
  try {
    const tenantId = tid(req)
    const id = BigInt(Number(req.params.id))
    const { motivo } = cancelarSchema.parse(req.body ?? {})

    const contrato = await prisma.contracts.findFirst({
      where: { id, tenant_id: BigInt(tenantId) },
      select: { id: true, status: true },
    })
    if (!contrato) throw errors.notFound('Contrato não encontrado.')
    if (contrato.status === 'assinado') {
      throw errors.unprocessable('Contrato assinado não pode ser cancelado: a assinatura e um fato registrado.')
    }

    const gravou = await prisma.contracts.updateMany({
      where: { id, tenant_id: BigInt(tenantId), status: 'pendente' },
      data: { status: 'cancelado', updated_at: new Date() },
    })
    if (gravou.count === 0) {
      throw errors.unprocessable(`Contrato ${contrato.status}: so contrato pendente pode ser cancelado.`)
    }

    // `POST` nao passa pelo middleware `registrarMotivoDaAcao`, que so trata
    // PUT e DELETE — por isso o motivo e gravado aqui, a mao.
    await prisma.motivos_de_acao.create({
      data: {
        tenant_id: BigInt(tenantId),
        usuario_id: req.auth?.userId ? BigInt(req.auth.userId) : null,
        entidade: 'contracts',
        registro_id: String(Number(req.params.id)),
        acao: 'cancelar',
        motivo_tipo: 'cancelamento_de_contrato',
        motivo_detalhe: motivo.slice(0, 500),
        created_at: new Date(),
      },
    })

    success(res, { id: Number(id), status: 'cancelado' }, 'Contrato cancelado. O link de assinatura deixou de valer.')
  } catch (e) { next(e) }
})

// POST /contracts/:id/send-whatsapp
/**
 * POST /contracts/:id/enviar — WhatsApp E e-mail, do cadastro, num botao so.
 *
 * ─── Por que substitui o /send-whatsapp ───────────────────────────────
 *
 * A rota antiga exigia o telefone DIGITADO e so falava WhatsApp. O cadastro do
 * cliente ja tem os tres campos; redigitar e a chance de mandar o contrato
 * para o numero errado — com link de assinatura valido dentro. E o e-mail nao
 * tinha por onde sair, embora a clausula 2a do contrato padrao prometa a
 * entrega dos documentos por e-mail.
 *
 * `/send-whatsapp` continua de pe e nao muda: ela e o que a tela antiga chama,
 * e quebra-la trocaria um envio manual por nenhum.
 *
 * ─── 422 so quando NADA saiu ──────────────────────────────────────────
 *
 * Um canal indisponivel nao derruba o outro: cliente sem e-mail recebe pelo
 * WhatsApp e a resposta diz exatamente isso. O 422 fica para o caso em que
 * nao ha por onde enviar — e ai dizer "enviado" seria mentira.
 */
contractsRouter.post('/contracts/:id/enviar', async (req, res, next) => {
  try {
    const tenantId = tid(req)
    const contractId = Number(req.params.id)
    const input = enviarSchema.parse(req.body ?? {})

    const contrato = await linhaParaEntrega(contractId, tenantId)
    if (!contrato) throw errors.notFound('Contrato não encontrado.')

    const r = await enviarLinkAoCliente(tenantId, contrato, input)

    if (!r.whatsapp.ok && !r.email.ok) {
      throw errors.unprocessable(
        `Não ha por onde enviar este contrato. WhatsApp: ${r.whatsapp.detalhe} E-mail: ${r.email.detalhe}`
      )
    }

    /**
     * UM ato, e nao um por canal: o fato e "o contrato foi posto a caminho".
     * O resumo diz por onde; os destinos NAO entram — o livro-razao aponta e
     * nao copia, senao e-mail e telefone de cliente parariam numa tabela que a
     * eliminacao de titular da LGPD nao alcanca.
     */
    const canais = [r.whatsapp.ok ? 'whatsapp' : null, r.email.ok ? 'e-mail' : null]
      .filter(Boolean)
      .join(' + ')
    await registrarAto({
      tenantId,
      ato: 'contrato_enviado',
      entidade: 'contracts',
      registroId: contractId,
      clienteId: contrato.client_id == null ? null : BigInt(String(contrato.client_id)),
      ok: true,
      resumo: `link de assinatura a caminho por ${canais}`,
      porConta: 'contratos',
    })

    success(
      res,
      { contract_id: contractId, sign_url: linkDeAssinatura(contrato.token, await baseDoTenant(tenantId)), ...r },
      `Contrato a caminho por ${canais}.`
    )
  } catch (e) { next(e) }
})

contractsRouter.post('/contracts/:id/send-whatsapp', async (req, res, next) => {
  try {
    const tenantId = tid(req)
    const contractId = Number(req.params.id)
    const input = sendWhatsAppSchema.parse(req.body ?? {})

    const rows = await prisma.$queryRaw<Array<Record<string, unknown>>>`
      SELECT c.*, cl.nome AS client_nome, cl.telefone AS client_telefone
      FROM contracts c
      LEFT JOIN clients cl ON cl.id = c.client_id AND cl.tenant_id = c.tenant_id
      WHERE c.id = ${BigInt(contractId)} AND c.tenant_id = ${BigInt(tenantId)}
    `
    const contract = rows[0]
    if (!contract) throw errors.notFound('Contrato não encontrado.')

    const telefone = String(input.telefone || contract.client_telefone || '')
    if (!telefone) throw errors.unprocessable('Telefone do cliente não informado.')

    const signUrl = linkDeAssinatura(String(contract.token), await baseDoTenant(tenantId))
    const texto = mensagemDeAssinatura(contract, signUrl)

    await prisma.whatsapp_queue.create({
      data: {
        tenant_id: BigInt(tenantId),
        numero: telefone,
        cliente_nome: String(contract.client_nome ?? ''),
        texto,
        status: 'pendente',
        created_at: new Date(),
      },
    })

    /**
     * O ato e "contrato posto a caminho", e nao "contrato entregue": quem
     * entrega e o worker da fila, que grava o proprio `mensagem_ao_cliente`.
     * Sao dois fatos, e o resumo diz qual e este — escrever "enviado" aqui
     * repetiria na tabela a confusao que a tela ja teve de desfazer.
     *
     * `telefone` NAO entra: o livro-razao aponta e nao copia.
     */
    await registrarAto({
      tenantId,
      ato: 'contrato_enviado',
      entidade: 'contracts',
      registroId: contractId,
      clienteId: contract.client_id == null ? null : BigInt(String(contract.client_id)),
      ok: true,
      resumo: 'link de assinatura enfileirado no whatsapp',
      porConta: 'contratos',
    })

    success(res, { contract_id: contractId, telefone, sign_url: signUrl }, 'Contrato enfileirado para envio via WhatsApp.')
  } catch (e) { next(e) }
})

// ============================================================
// PDF DO CONTRATO
//
// A vistoria de 26/08/2026 registrou: o aceite era completo e defensavel, e o
// DOCUMENTO existia so como texto numa coluna. Faltava o artefato fechado —
// aquilo que se anexa a um processo, se manda por e-mail, se imprime.
//
// Sao DUAS portas para o mesmo documento, e a segunda nao e conveniencia:
//
//   - a do painel, autenticada, para a empresa arquivar;
//   - a PUBLICA por token, para o CLIENTE guardar a via dele. Sem ela, quem
//     assinou depende de pedir a copia para a empresa que esta do outro lado
//     do contrato — e a via do contratante e dele, nao um favor.
//
// A publica exige o token, que ja e o segredo que autoriza assinar. Quem tem o
// token e quem recebeu o link.
// ============================================================

/**
 * Coluna opcional como texto: o valor, ou `null` quando vazio.
 *
 * Existe porque `$queryRaw` devolve `unknown` e cada campo do bloco de aceite
 * repetia o mesmo ternario. Cinco copias da mesma linha somavam complexidade
 * em `pdfDaLinha` sem dizer nada — e a sexta, a da assinatura desenhada,
 * estourou o teto do lint.
 */
const textoOuNulo = (v: unknown): string | null => (v ? String(v) : null)

/**
 * Monta o PDF a partir da linha do banco, para as duas rotas abaixo.
 *
 * O dominio de conferencia sai de `contract.tenant_id`, e nao da sessao: uma
 * das duas rotas e PUBLICA (o cliente baixando a propria via, sem login), e ali
 * nao ha sessao nenhuma de onde tirar a empresa. A linha do contrato sempre
 * sabe de quem ele e.
 */
async function pdfDaLinha(contract: Record<string, unknown>): Promise<Buffer> {
  const { gerarPdfDoContrato } = await import('./contrato-pdf.js')
  const data = contract.assinado_em
  const base = await baseDoTenant(contract.tenant_id == null ? null : BigInt(String(contract.tenant_id)))
  return gerarPdfDoContrato({
    conteudo: String(contract.conteudo ?? ''),
    url_de_conferencia: linkDeConferencia(null, base),
    empresa: String(contract.empresa_nome ?? 'RASTOR'),
    referencia: `CT-${String(contract.id ?? '').padStart(6, '0')}`,
    status: String(contract.status ?? 'pendente'),
    assinado_em: data instanceof Date ? data : data ? new Date(String(data)) : null,
    assinatura_nome: textoOuNulo(contract.assinatura_nome),
    assinatura_cpf: textoOuNulo(contract.assinatura_cpf),
    assinatura_ip: textoOuNulo(contract.assinatura_ip),
    assinatura_imagem: textoOuNulo(contract.assinatura_imagem),
  })
}

/**
 * `inline`, e nao `attachment`: o cliente quer LER antes de decidir salvar, e
 * navegador de celular baixando arquivo sem mostrar e o caminho mais curto
 * para ele nao ler o contrato que vai assinar.
 */
function entregarPdf(res: RespostaExpress, pdf: Buffer, referencia: string): void {
  res.setHeader('Content-Type', 'application/pdf')
  res.setHeader('Content-Disposition', `inline; filename="${referencia}.pdf"`)
  res.setHeader('Content-Length', String(pdf.length))
  res.end(pdf)
}

contractsRouter.get('/contracts/:id/pdf', async (req, res, next) => {
  try {
    const tenantId = BigInt(tid(req))
    const rows = await prisma.$queryRaw<Array<Record<string, unknown>>>`
      SELECT c.*, t.empresa_nome
        FROM contracts c
        LEFT JOIN tenants t ON t.id = c.tenant_id
       WHERE c.id = ${BigInt(req.params.id!)} AND c.tenant_id = ${tenantId}
    `
    const contract = rows[0]
    if (!contract) throw errors.notFound('Contrato não encontrado.')
    entregarPdf(res, await pdfDaLinha(contract), `CT-${String(contract.id).padStart(6, '0')}`)
  } catch (e) { next(e) }
})

contractsPublicRouter.get('/contracts/sign/:token/pdf', async (req, res, next) => {
  try {
    const rows = await prisma.$queryRaw<Array<Record<string, unknown>>>`
      SELECT c.*, t.empresa_nome
        FROM contracts c
        LEFT JOIN tenants t ON t.id = c.tenant_id
       WHERE c.token = ${req.params.token}
    `
    const contract = rows[0]
    // Contrato expirado CONTINUA baixando: quem assinou tem direito a via, e
    // o prazo de expiracao vale para ASSINAR, nao para guardar copia.
    if (!contract) throw errors.notFound('Contrato não encontrado.')
    entregarPdf(res, await pdfDaLinha(contract), `CT-${String(contract.id).padStart(6, '0')}`)
  } catch (e) { next(e) }
})
