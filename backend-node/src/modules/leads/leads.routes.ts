// Funil de Vendas (Pipeline) - CRUD de leads + transicao de estagio +
// conversao lead-cliente + metricas do funil.
//
// Estagios: novo -> qualificado -> proposta -> negociacao -> ganho/perdido

import { Router } from 'express'
import { z } from 'zod'
import { Prisma } from '@prisma/client'
import { prisma, sql, empty } from '../../config/database.js'
import { soODono, escopoDoVendedor } from '../../core/escopo-do-dono.js'
import { requireAuth } from '../../middleware/auth.js'
import { requireTenant } from '../../middleware/tenant.js'
import { requireProfile } from '../../middleware/profile.js'
import { success, errors } from '../../core/response.js'
import { mesesAtras } from '../../core/dates.js'
import { contem } from '../../core/busca.js'
import { padronizarCaixa } from '../../core/caixa-do-cadastro.js'
import { criarNaTransacao as criarClienteNaTransacao } from '../clients/clients.service.js'
import { temPlaca } from '../clients/veiculo-do-cadastro.js'
import { motivoDeDocumentoInvalido } from '../../core/documento.js'
import {
  telefoneDoCadastro, motivoDeTelefoneInvalido, semTelefoneQueNaoMudou,
} from '../../core/telefone.js'
import { exigirUsuarioDoTenant, exigirIndicadorParceiroDoTenant } from '../../core/vinculos.js'
import { camposDaConversao } from './indicacao-do-lead.js'

export const leadsRouter = Router()
leadsRouter.use('/leads', requireAuth, requireTenant, requireProfile('admin', 'supervisor', 'vendedor'))

/**
 * IMPORTAR LEADS DE PLANILHA, pelo proprio funil.
 *
 * Pedido do dono em 07/10/2026: a importacao existia so em
 * `POST /admin/bulk-import`, que e da PLATAFORMA (super_admin escolhe a
 * empresa). Quem cadastra lead nao chega la — e a planilha de contatos e
 * justamente o que a empresa tem no primeiro dia.
 *
 * ─── Tres diferencas para a rota da plataforma ────────────────────────
 *
 * 1. A EMPRESA sai da sessao, nunca do corpo. A rota da plataforma recebe
 *    `tenant_id` porque quem a chama esta fora de qualquer empresa; aqui
 *    aceitar esse campo seria deixar uma empresa escrever na outra.
 * 2. O VENDEDOR importa como DONO. O escopo dele so enxerga os leads dele
 *    (`escopoDoVendedor`): sem isto, ele subiria uma planilha e o funil
 *    continuaria vazio na tela — os leads existiriam para todos, menos para
 *    quem os importou.
 * 3. O LIMITE e por requisicao (2.000 linhas). A planilha de migracao de
 *    verdade vem em dezenas de milhares, e isso e trabalho da area da
 *    plataforma, com a empresa escolhida a dedo.
 *
 * A REGRA de importar lead nao e reescrita aqui: ela e a mesma funcao da
 * plataforma (`importLeads`), importada sob demanda. O `import()` e dinamico
 * de proposito — `bulk-import` importa constantes DESTE arquivo, e um import
 * estatico fecharia o ciclo entre os dois modulos.
 */
const importacaoSchema = z.object({
  linhas: z.array(z.record(z.unknown()))
    .min(1, 'A planilha nao tem nenhuma linha.')
    .max(2000, 'Mande ate 2.000 linhas por vez.'),
})

leadsRouter.post('/leads/importar', async (req, res, next) => {
  try {
    const tenantId = tid(req)
    const { linhas } = importacaoSchema.parse(req.body ?? {})

    const escopo = escopoDoVendedor(req)
    const doVendedor = escopo.restrito ? req.auth?.user?.email ?? null : null
    const prontas = doVendedor
      ? linhas.map((l) => ({ ...l, vendedor_email: doVendedor }))
      : linhas

    const { importLeads } = await import('../bulk-import/bulk-import.routes.js')
    const r = await importLeads(tenantId, prontas)
    success(res, r, `Importação concluída: ${r.imported} lead(s) no funil.`)
  } catch (e) { next(e) }
})

// O vendedor so alcanca o lead DELE — abrir, editar, mover no funil,
// converter, excluir. Ver `core/escopo-do-dono.ts`.
leadsRouter.use('/leads/:id', soODono(
  escopoDoVendedor,
  async (id, tenantId) => (await prisma.client_leads.findFirst({
    where: { id, tenant_id: tenantId }, select: { vendedor_id: true },
  }))?.vendedor_id,
  'Lead'
))

/** O recorte do vendedor em SQL cru: so os leads dele. Vazio para a gestao. */
function soDoVendedor(req: Parameters<typeof escopoDoVendedor>[0], coluna: 'vendedor_id' | 'cl.vendedor_id') {
  const e = escopoDoVendedor(req)
  if (!e.restrito || e.dono === null) return empty
  return coluna === 'cl.vendedor_id' ? sql`AND cl.vendedor_id = ${e.dono}` : sql`AND vendedor_id = ${e.dono}`
}

/**
 * Os codigos do funil, exportados porque a IMPORTACAO DE PLANILHA precisa dos
 * mesmos (`modules/bulk-import`).
 *
 * Exportar em vez de repetir a lista la: `estagio` fora desta lista nao da
 * erro em lugar nenhum — a coluna e um `varchar` —, mas o lead desaparece do
 * quadro do funil, que soma por estagio conhecido (`stageCounts`, acima). Duas
 * copias da lista concordariam justamente quando as duas esquecessem um
 * estagio novo.
 */
export const ESTAGIO = z.enum(['novo', 'qualificado', 'proposta', 'negociacao', 'ganho', 'perdido'])
export const ORIGEM = z.enum(['site', 'whatsapp', 'indicacao', 'instagram', 'google_ads', 'facebook_ads', 'telefone', 'outdoor', 'outros'])
const MOTIVO_PERDA = z.enum(['preco', 'sem_interesse', 'concorrente', 'sem_contato', 'plano_nao_serve', 'outros'])

const ESTAGIOS_VALIDOS = ['novo', 'qualificado', 'proposta', 'negociacao', 'ganho', 'perdido'] as const

/**
 * Quem esta convertendo — vai para a linha de historico do cliente.
 *
 * Recusa em vez de cair para zero: `client_status_history.user_id` nao tem
 * chave estrangeira, entao um zero entraria calado e o historico passaria a
 * dizer que a conversao foi feita por um usuario que nao existe. `requireAuth`
 * sempre preenche isto, entao a recusa e uma rede, nao um caminho.
 */
function usuarioAtual(req: { auth?: { userId?: number } }): number {
  if (!req.auth?.userId) throw errors.forbidden('Usuário não identificado.')
  return req.auth.userId
}

function tid(req: { auth?: { tenantId: number | null } }): number {
  if (!req.auth?.tenantId) throw errors.forbidden('Tenant não definido.')
  return req.auth.tenantId
}

function toBigIntOrNull(v: unknown): bigint | null {
  if (v === null || v === undefined || v === '') return null
  const n = Number(v)
  if (!Number.isFinite(n) || n <= 0) return null
  return BigInt(n)
}

/**
 * Lead aberto PELO vendedor e dele. A lista de responsaveis da tela vem de
 * `/users`, que o vendedor nao le — sem isto o lead nascia sem dono e, na
 * conversao, o cliente tambem (22/09/2026). Fora de `POST /leads` para nao
 * engordar uma funcao que ja passa do teto de complexidade.
 */
function responsavelDoLead(
  req: { auth?: { perfil?: string; userId?: number } },
  informado: number | string | null | undefined,
): number | string | null | undefined {
  if (req.auth?.perfil === 'vendedor' && !informado) return req.auth.userId
  return informado
}

/** Os campos que a edicao do lead escreve. */
export const CAMPOS_EDITAVEIS_DO_LEAD = [
  'nome', 'cpf_cnpj', 'telefone', 'whatsapp', 'email', 'email_secundario',
  'endereco', 'cidade', 'estado', 'cep',
  'veiculo_modelo', 'veiculo_marca', 'veiculo_ano', 'veiculo_placa',
  'veiculo_tipo', 'veiculo_cor',
  'plano', 'estagio', 'origem', 'observacao',
] as const

/**
 * A caixa do funil — a mesma do cadastro de cliente, e nao por simetria:
 * "Converter em Cliente" COPIA estes campos para `clients`. Lead gravado em
 * caixa mista produz cliente em caixa mista, por uma porta que a tela de
 * Clientes nao vigia.
 *
 * `estagio`, `origem` e `motivo_perda` ficam intocados: sao codigos que o
 * codigo compara (`estagio === 'ganho'`), nao texto que alguem le.
 */
export const CAIXA_DO_LEAD = {
  minusculas: ['email', 'email_secundario'],
  intocadas: ['estagio', 'origem', 'motivo_perda', 'proxima_acao'],
} as const

/**
 * O TELEFONE DO LEAD, na forma em que o painel disca.
 *
 * ─── O prejuizo real, medido em 08/10/2026 ──────────────────────────
 *
 * Relato: "os leads, por exemplo o numero 11991785801, estao ficando salvos
 * como (55) 119917858, ai nao ta dando pra discar". No banco de producao, no
 * mesmo dia: **1.018 de 1.311 leads** de uma empresa com treze digitos no
 * telefone, todos comecando em 55 — a carteira inteira, subida por planilha
 * exportada de sistema que grava no formato internacional.
 *
 * A importacao ja limpa na porta dela (`bulk-import`), mas lead tambem entra
 * por AQUI: formulario do site, bot de WhatsApp e aplicativo postam direto na
 * rota. Sem esta transformacao, consertar so a planilha deixaria as outras
 * tres portas abertas para o mesmo defeito.
 *
 * Guarda a regra de `core/telefone.ts`: so digitos, e o 55 fora da frente
 * quando o que sobra tem o tamanho de um numero daqui. Duas consequencias
 * deliberadas:
 *
 * - **A mascara sai.** O formulario manda "(11) 99178-5801" e o banco passa a
 *   guardar `11991785801`, igual ao que a planilha grava. Era a divergencia
 *   que fazia o mesmo cliente contar como dois contatos na checagem de
 *   repetido do importador. Nenhuma tela perde nada: todas mascaram na
 *   abertura (ver `formatPhone`).
 * - **O que nao e numero passa intacto.** "nao tem" continua "nao tem": campo
 *   de cadastro que recusa o que nao entende perde dado, e anotacao estranha
 *   quem atende confere — telefone apagado, nao.
 */
const campoDeTelefone = (rotulo: string, soCelular = false) => z
  .string()
  .max(20)
  .optional()
  .nullable()
  .transform((v) => {
    if (v === null || v === undefined) return v
    return telefoneDoCadastro(v) || v
  })
  /*
   * As duas formas recusadas: onze digitos sem 9 na terceira casa (numero
   * truncado pela mascara antiga) e dez digitos COM 9 na terceira casa
   * (celular de antes do nono digito). Nenhum telefone do Brasil tem essas
   * formas — ver `motivoDeTelefoneInvalido` em `core/telefone.ts`, que explica
   * as duas e por que o fixo de dez digitos continua passando.
   *
   * A recusa vem DEPOIS do transform de proposito: o transform e quem tira o
   * 55 de 12 e 13 digitos, e um `5511991785801` legitimo de planilha tem que
   * virar `11991785801` e passar, nao bater aqui.
   *
   * Isto e o que fecha o ciclo: sem a recusa, reabrir a ficha e salvar
   * regravava o numero estragado, e o lead nunca mais saia desse estado por
   * conta propria. Mascara consertada arruma quem ENTRA; a recusa arruma quem
   * ja esta dentro, porque obriga a correcao a passar por quem tem o numero.
   *
   * O rotulo entra como parametro porque a mesma regra vale para dois campos:
   * "Telefone ... esta incompleto" num erro de WhatsApp manda a pessoa olhar o
   * campo errado.
   */
  .superRefine((v, ctx) => {
    const motivo = motivoDeTelefoneInvalido(v, rotulo, { soCelular })
    if (motivo) ctx.addIssue({ code: z.ZodIssueCode.custom, message: motivo })
  })

const baseSchema = z.object({
  nome: z.string().min(1).max(255),
  // Mesma conferencia do cadastro de cliente, e pelo mesmo motivo: a conversao
  // do lead COPIA `cpf_cnpj` para `clients` sem passar pela validacao de la
  // (ver a criacao em `converter`). Sem esta linha, o lead seria a porta dos
  // fundos para o documento errado que o gateway recusa meses depois.
  // Vazio continua passando — lead novo quase sempre nasce sem documento.
  cpf_cnpj: z
    .string()
    .max(20)
    .optional()
    .nullable()
    .superRefine((v, ctx) => {
      const motivo = motivoDeDocumentoInvalido(v)
      if (motivo) ctx.addIssue({ code: z.ZodIssueCode.custom, message: motivo })
    }),
  telefone: campoDeTelefone('Telefone'),
  // `soCelular`: WhatsApp nao atende em fixo, e e este campo que vira `wa.me`
  // e mensagem da regua. Ver `motivoDeTelefoneInvalido` em `core/telefone.ts`.
  whatsapp: campoDeTelefone('WhatsApp', true),
  email: z.string().max(255).optional().nullable(),
  email_secundario: z.string().max(255).optional().nullable(),
  endereco: z.string().max(255).optional().nullable(),
  cidade: z.string().max(255).optional().nullable(),
  estado: z.string().max(2).optional().nullable(),
  cep: z.string().max(10).optional().nullable(),
  veiculo_modelo: z.string().max(255).optional().nullable(),
  veiculo_marca: z.string().max(100).optional().nullable(),
  veiculo_ano: z.string().max(4).optional().nullable(),
  veiculo_quantidade: z.union([z.number(), z.string()]).optional(),
  veiculo_placa: z.string().max(10).optional().nullable(),
  // O tipo e a cor do veiculo que ele quer rastrear. Nao sao enfeite do
  // formulario: sao o que o icone do funil desenha e com que cor — ver o
  // comentario das colunas no schema.
  veiculo_tipo: z.string().max(20).optional().nullable(),
  veiculo_cor: z.string().max(30).optional().nullable(),
  plano: z.string().max(255).optional().nullable(),
  vendedor_id: z.union([z.number(), z.string()]).optional().nullable(),
  // O parceiro que trouxe o lead (cadastro Indicadores, em Equipe). Vazio da
  // tela chega como '' e vira nulo em `toBigIntOrNull`.
  indicador_id: z.union([z.number(), z.string()]).optional().nullable(),
  estagio: ESTAGIO.optional(),
  origem: ORIGEM.optional().nullable(),
  valor_estimado: z.union([z.number(), z.string()]).optional(),
  observacao: z.string().optional().nullable(),
  /*
   * O AGENDAMENTO, e por que ele aceita as duas formas.
   *
   * A tela manda o instante declarado (`2026-10-09T17:30:00.000Z`). Uma aba
   * aberta desde antes do deploy manda a hora de parede crua
   * (`2026-10-09T14:30`), e `new Date` a resolve no fuso da API
   * (`America/Sao_Paulo`) — o mesmo instante. As duas formas gravam certo
   * desde que a coluna seja `timestamptz`, que e o que o delta de 08/10/2026
   * fez; antes dela, a conversao dependia do fuso da SESSAO do PostgreSQL.
   *
   * O refine existe para o terceiro caso: texto que nao e data nenhuma. Sem
   * ele, `new Date('qualquer coisa')` vira `Invalid Date`, o Prisma estoura e
   * a tela recebe 500 — erro de servidor para o que e erro de campo, e sem
   * dizer QUAL campo (ver `erro-de-validacao-nomeia-o-campo.test.ts`).
   */
  proxima_acao: z
    .string()
    .optional()
    .nullable()
    .superRefine((v, ctx) => {
      if (v === null || v === undefined || v === '') return
      if (Number.isNaN(new Date(v).getTime())) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: `Próxima ação: "${v}" não é uma data válida.` })
      }
    }),
})

// ============================================================
// GET /leads (lista com filtros)
// ============================================================
leadsRouter.get('/leads', async (req, res, next) => {
  try {
    const tenantId = BigInt(tid(req))
    const estagio = typeof req.query.estagio === 'string' && (ESTAGIOS_VALIDOS as readonly string[]).includes(req.query.estagio) ? req.query.estagio : null
    const origem = typeof req.query.origem === 'string' ? req.query.origem : null
    const search = typeof req.query.search === 'string' ? req.query.search : null

    const where: Prisma.client_leadsWhereInput = { tenant_id: tenantId }
    const escopo = escopoDoVendedor(req)
    if (escopo.restrito && escopo.dono !== null) where.vendedor_id = escopo.dono
    if (estagio) where.estagio = estagio
    if (origem) where.origem = origem
    if (search) {
      where.OR = [
        { nome: contem(search) },
        { cpf_cnpj: contem(search) },
        { telefone: contem(search) },
        { email: contem(search) },
      ]
    }

    // ORDEM CRONOLOGICA DE ENTRADA: o que entrou HOJE fica no topo da coluna,
    // e os dias anteriores vem atras. Era `proxima_acao asc`, e isso embaralhava
    // o quadro — na mesma coluna aparecia um lead de "2mes", depois um de
    // "1mes", depois um de "3mes", porque quem mandava era a data da proxima
    // acao (e quem nao tinha proxima acao caia no fim, ja que NULL vai por
    // ultimo no ASC do Postgres). Quem abre o funil procura o que chegou agora.
    //
    // O lead atrasado nao fica invisivel por causa disso: o cartao ja o marca
    // com borda vermelha e com "Atrasada · <data>" (ver `LeadCard` em
    // frontend/src/pages/Leads.jsx) — o aviso e a COR, nao a posicao.
    const items = await prisma.client_leads.findMany({
      where,
      // `nulls: 'last'` e obrigatorio: `created_at` aceita nulo e o DESC do
      // Postgres poe NULL PRIMEIRO — sem isso, o lead sem data de criacao
      // encabecaria a coluna, que e o oposto do pedido.
      orderBy: [{ created_at: { sort: 'desc', nulls: 'last' } }, { id: 'desc' }],
      take: 500,
    })

    // counts por estagio (todos do tenant — ou todos DO VENDEDOR —, ignora
    // os filtros aplicados)
    const counts = await prisma.$queryRaw<Array<{ estagio: string; qtd: bigint; total: unknown }>>`
      SELECT estagio, COUNT(*) AS qtd, COALESCE(SUM(valor_estimado), 0) AS total
      FROM client_leads WHERE tenant_id = ${tenantId} ${soDoVendedor(req, 'vendedor_id')}
      GROUP BY estagio
    `
    const stageCounts: Record<string, { qtd: number; total: number }> = {}
    for (const e of ESTAGIOS_VALIDOS) stageCounts[e] = { qtd: 0, total: 0 }
    for (const row of counts) {
      stageCounts[row.estagio] = { qtd: Number(row.qtd), total: Number(row.total ?? 0) }
    }

    res.json({ success: true, data: items, meta: { stageCounts, total: items.length } })
  } catch (e) { next(e) }
})

// ============================================================
// GET /leads/indicadores - o seletor "Indicado por" do formulario
// ============================================================
// So `id` e `nome`, dos ATIVOS. O cadastro completo (`/indicadores`) traz CPF
// e chave PIX e e de admin, supervisor e financeiro; o vendedor, que e quem
// mais abre lead, levaria 403 e o seletor ficaria vazio. Declarada ANTES de
// `/leads/:id`, que a engoliria.
leadsRouter.get('/leads/indicadores', async (req, res, next) => {
  try {
    const itens = await prisma.indicadores.findMany({
      where: { tenant_id: BigInt(tid(req)), status: 'ativo' },
      select: { id: true, nome: true },
      orderBy: { nome: 'asc' },
      take: 1000,
    })
    success(res, itens)
  } catch (e) { next(e) }
})

// ============================================================
// GET /leads/veiculos-conhecidos - sugestoes de Marca e Modelo
// ============================================================
//
// O QUE A EMPRESA JA CADASTROU, e nao um catalogo de fabrica.
//
// Marca e modelo do lead eram dois campos em branco: a mesma picape entrava
// como "VW", "VOLKSWAGEN" e "VOLKS", e o icone do veiculo (que le o tipo) e a
// busca por modelo passam a depender de quem digitou melhor. Pedido do dono em
// 08/10/2026, logo depois do campo Plano: "no campo veiculo tambem tem que
// puxar as opcoes".
//
// Nao existe tabela de modelos no RASTOR — nem faria sentido manter uma a mao,
// com milhares de modelos que mudam todo ano. O que existe e o que a propria
// empresa ja escreveu, nas duas pontas do funil: os VEICULOS do cadastro (onde
// a consulta de placa grava a grafia oficial da wdapi2) e os LEADS anteriores.
//
// Por frequencia, de proposito: a sugestao que aparece primeiro e a que a
// empresa mais usa, e e assim que a segunda pessoa escreve igual a primeira.
//
// `/vehicles` nao serve para isto: ela e de admin e supervisor, e quem mais
// abre lead e o VENDEDOR — ele levaria 403 e os campos ficariam sem sugestao.
// Declarada ANTES de `/leads/:id`, que a engoliria.
leadsRouter.get('/leads/veiculos-conhecidos', async (req, res, next) => {
  try {
    const tenantId = BigInt(tid(req))
    // UNION ALL + GROUP BY, e nao DISTINCT: a contagem e o que ordena. O
    // `trim`/`upper` junta "Fiat " e "FIAT", que no cadastro convivem.
    const linhas = await prisma.$queryRaw<Array<{ marca: string; modelo: string | null; qtd: bigint }>>`
      SELECT marca, modelo, COUNT(*) AS qtd FROM (
        SELECT UPPER(TRIM(marca)) AS marca, UPPER(TRIM(COALESCE(modelo, ''))) AS modelo
          FROM vehicles WHERE tenant_id = ${tenantId}
        UNION ALL
        SELECT UPPER(TRIM(veiculo_marca)), UPPER(TRIM(COALESCE(veiculo_modelo, '')))
          FROM client_leads WHERE tenant_id = ${tenantId}
      ) t
      WHERE marca IS NOT NULL AND marca <> ''
      GROUP BY marca, modelo
      ORDER BY qtd DESC, marca ASC, modelo ASC
    `

    // As marcas saem daqui somadas, e nao de uma segunda consulta: a marca
    // mais usada e a soma de todos os modelos dela, e duas consultas poderiam
    // discordar entre si no mesmo instante.
    const porMarca = new Map<string, number>()
    const modelos: Array<{ marca: string; modelo: string }> = []
    for (const l of linhas) {
      const qtd = Number(l.qtd)
      porMarca.set(l.marca, (porMarca.get(l.marca) ?? 0) + qtd)
      if (l.modelo) modelos.push({ marca: l.marca, modelo: l.modelo })
    }
    const marcas = [...porMarca.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([marca]) => marca)

    success(res, { marcas, modelos })
  } catch (e) { next(e) }
})

// ============================================================
// GET /leads/funnel (metricas agregadas)
// ============================================================
leadsRouter.get('/leads/funnel', async (req, res, next) => {
  try {
    const tenantId = BigInt(tid(req))
    const meses = z.coerce.number().int().min(1).max(24).default(3).safeParse(req.query.meses)
    const m = meses.success ? meses.data : 3
    // O funil do vendedor e o DELE: estagios, origens e conversao so dos
    // leads dele, e o ranking so com a linha dele.
    const doVendedor = soDoVendedor(req, 'vendedor_id')
    const doVendedorCl = soDoVendedor(req, 'cl.vendedor_id')

    const [byStage, byOrigem, bySeller, conversao] = await Promise.all([
      // Por estagio (qtd + valor)
      prisma.$queryRaw<Array<{ estagio: string; qtd: bigint; total: unknown }>>`
        SELECT estagio, COUNT(*) AS qtd, COALESCE(SUM(valor_estimado), 0) AS total
        FROM client_leads
        WHERE tenant_id = ${tenantId}
          AND created_at >= ${mesesAtras(m)}
          ${doVendedor}
        GROUP BY estagio
      `,
      // Por origem (qtd, ganhos, taxa conversao)
      prisma.$queryRaw<Array<{ origem: string | null; qtd: bigint; ganhos: bigint }>>`
        SELECT origem, COUNT(*) AS qtd,
               SUM(CASE WHEN estagio = 'ganho' THEN 1 ELSE 0 END) AS ganhos
        FROM client_leads
        WHERE tenant_id = ${tenantId}
          AND created_at >= ${mesesAtras(m)}
          ${doVendedor}
        GROUP BY origem
        ORDER BY qtd DESC
      `,
      // Por vendedor
      prisma.$queryRaw<Array<{ vendedor_id: bigint | null; vendedor_nome: string | null; qtd: bigint; ganhos: bigint; total: unknown }>>`
        SELECT cl.vendedor_id, u.nome AS vendedor_nome,
               COUNT(*) AS qtd,
               SUM(CASE WHEN cl.estagio = 'ganho' THEN 1 ELSE 0 END) AS ganhos,
               COALESCE(SUM(CASE WHEN cl.estagio = 'ganho' THEN cl.valor_estimado ELSE 0 END), 0) AS total
        FROM client_leads cl
        LEFT JOIN users u ON u.id = cl.vendedor_id AND u.tenant_id = cl.tenant_id
        WHERE cl.tenant_id = ${tenantId}
          AND cl.created_at >= ${mesesAtras(m)}
          ${doVendedorCl}
        GROUP BY cl.vendedor_id, u.nome
        ORDER BY qtd DESC
      `,
      // Conversao geral
      prisma.$queryRaw<Array<{ total: bigint; ganhos: bigint; perdidos: bigint; em_andamento: bigint }>>`
        SELECT COUNT(*) AS total,
               SUM(CASE WHEN estagio = 'ganho' THEN 1 ELSE 0 END) AS ganhos,
               SUM(CASE WHEN estagio = 'perdido' THEN 1 ELSE 0 END) AS perdidos,
               SUM(CASE WHEN estagio NOT IN ('ganho','perdido') THEN 1 ELSE 0 END) AS em_andamento
        FROM client_leads
        WHERE tenant_id = ${tenantId}
          AND created_at >= ${mesesAtras(m)}
          ${doVendedor}
      `,
    ])

    const stages: Record<string, { qtd: number; total: number }> = {}
    for (const e of ESTAGIOS_VALIDOS) stages[e] = { qtd: 0, total: 0 }
    for (const r of byStage) stages[r.estagio] = { qtd: Number(r.qtd), total: Number(r.total ?? 0) }

    const conv = conversao[0]
    const totalLeads = Number(conv?.total ?? 0)
    const totalGanhos = Number(conv?.ganhos ?? 0)
    const totalPerdidos = Number(conv?.perdidos ?? 0)
    const totalAndamento = Number(conv?.em_andamento ?? 0)
    const fechados = totalGanhos + totalPerdidos
    const winRate = fechados > 0 ? Math.round((totalGanhos / fechados) * 1000) / 10 : 0
    const conversaoTotal = totalLeads > 0 ? Math.round((totalGanhos / totalLeads) * 1000) / 10 : 0

    success(res, {
      meses: m,
      stages,
      por_origem: byOrigem.map((r) => ({
        origem: r.origem ?? '-',
        qtd: Number(r.qtd),
        ganhos: Number(r.ganhos),
        taxa_conv_pct: Number(r.qtd) > 0 ? Math.round((Number(r.ganhos) / Number(r.qtd)) * 1000) / 10 : 0,
      })),
      por_vendedor: bySeller.map((r) => ({
        vendedor_id: r.vendedor_id ? Number(r.vendedor_id) : null,
        vendedor_nome: r.vendedor_nome ?? 'Sem vendedor',
        qtd: Number(r.qtd),
        ganhos: Number(r.ganhos),
        valor_ganho: Number(r.total ?? 0),
        taxa_conv_pct: Number(r.qtd) > 0 ? Math.round((Number(r.ganhos) / Number(r.qtd)) * 1000) / 10 : 0,
      })),
      total_leads: totalLeads,
      ganhos: totalGanhos,
      perdidos: totalPerdidos,
      em_andamento: totalAndamento,
      win_rate_pct: winRate,
      conversao_total_pct: conversaoTotal,
    })
  } catch (e) { next(e) }
})

// ============================================================
// GET /leads/:id
// ============================================================
leadsRouter.get('/leads/:id', async (req, res, next) => {
  try {
    const id = BigInt(Number(req.params.id))
    const tenantId = BigInt(tid(req))
    const lead = await prisma.client_leads.findFirst({ where: { id, tenant_id: tenantId } })
    if (!lead) throw errors.notFound('Lead não encontrado.')
    success(res, lead)
  } catch (e) { next(e) }
})

// ============================================================
// POST /leads
// ============================================================
leadsRouter.post('/leads', async (req, res, next) => {
  try {
    const input = padronizarCaixa(baseSchema.parse(req.body), CAIXA_DO_LEAD)
    const tenantId = BigInt(tid(req))
    input.vendedor_id = responsavelDoLead(req, input.vendedor_id)
    // Lead aberto pelo vendedor e SEMPRE dele (26/09/2026): ele so ve os
    // proprios leads, e um lead em nome de colega sumiria da tela ao salvar.
    if (req.auth?.perfil === 'vendedor') input.vendedor_id = req.auth.userId
    // O responsavel do funil e um `users`, e vinha do corpo sem dono
    // conferido. A listagem resolve o nome por JOIN — oraculo enumeravel.
    await exigirUsuarioDoTenant(input.vendedor_id, tenantId)
    await exigirIndicadorParceiroDoTenant(input.indicador_id, tenantId)
    const indicadorId = toBigIntOrNull(input.indicador_id)
    const conversao = input.estagio === 'ganho' ? await camposDaConversao(tenantId, indicadorId, null) : {}
    const lead = await prisma.client_leads.create({
      data: {
        tenant_id: tenantId,
        nome: input.nome,
        cpf_cnpj: input.cpf_cnpj ?? null,
        telefone: input.telefone ?? null,
        whatsapp: input.whatsapp ?? null,
        email: input.email ?? null,
        email_secundario: input.email_secundario ?? null,
        endereco: input.endereco ?? null,
        cidade: input.cidade ?? null,
        estado: input.estado ?? null,
        cep: input.cep ?? null,
        veiculo_modelo: input.veiculo_modelo ?? null,
        veiculo_marca: input.veiculo_marca ?? null,
        veiculo_ano: input.veiculo_ano ?? null,
        veiculo_quantidade: Number(input.veiculo_quantidade ?? 1),
        veiculo_placa: input.veiculo_placa ?? null,
        veiculo_tipo: input.veiculo_tipo ?? null,
        veiculo_cor: input.veiculo_cor ?? null,
        plano: input.plano ?? null,
        vendedor_id: toBigIntOrNull(input.vendedor_id),
        indicador_id: indicadorId,
        ...conversao,
        estagio: input.estagio ?? 'novo',
        origem: input.origem ?? null,
        valor_estimado: Number(input.valor_estimado ?? 0),
        observacao: input.observacao ?? null,
        proxima_acao: input.proxima_acao ? new Date(input.proxima_acao) : null,
        status: input.estagio === 'ganho' ? 'convertido' : input.estagio === 'perdido' ? 'descartado' : 'novo',
        created_at: new Date(),
        updated_at: new Date(),
      },
    })
    success(res, lead, 'Lead cadastrado.', 201)
  } catch (e) { next(e) }
})

/**
 * O que muda na indicacao quando o lead e editado.
 *
 * Troca de indicador e conferida como o vendedor. Se o lead TERMINA a edicao
 * ganho — porque acabou de virar, ou porque ja era e o indicador mudou —, a
 * recompensa e congelada de novo: senao o fechamento pagaria o parceiro
 * antigo, ou pagaria zero ao novo.
 */
async function indicacaoNaEdicao(
  tenantId: bigint,
  atual: { status: string; indicador_id: bigint | null; data_conversao: Date | null },
  input: { indicador_id?: number | string | null },
  novoStatus: string | undefined
): Promise<Record<string, unknown>> {
  const saida: Record<string, unknown> = {}
  let indicadorId = atual.indicador_id
  if ('indicador_id' in input) {
    await exigirIndicadorParceiroDoTenant(input.indicador_id, tenantId)
    indicadorId = toBigIntOrNull(input.indicador_id)
    saida.indicador_id = indicadorId
  }
  const ficaGanho = (novoStatus ?? atual.status) === 'convertido'
  const virouAgora = novoStatus === 'convertido' && atual.status !== 'convertido'
  const trocouIndicador = 'indicador_id' in input && indicadorId !== atual.indicador_id
  if (ficaGanho && (virouAgora || trocouIndicador)) {
    // Virou ganho AGORA: a conversao e de hoje, mesmo que uma passagem antiga
    // pelo ganho tenha deixado data gravada.
    Object.assign(saida, await camposDaConversao(tenantId, indicadorId, virouAgora ? null : atual.data_conversao))
  }
  return saida
}

// ============================================================
// PUT /leads/:id
// ============================================================
leadsRouter.put('/leads/:id', async (req, res, next) => {
  try {
    const id = BigInt(Number(req.params.id))
    const tenantId = BigInt(tid(req))
    const exists = await prisma.client_leads.findFirst({
      where: { id, tenant_id: tenantId },
      // `telefone` e `whatsapp` entram no select por causa da faixa de recusa:
      // sem o valor gravado nao ha como saber se o numero recusado no corpo e
      // uma TENTATIVA de escrever ou so o reenvio do que ja esta la.
      select: {
        id: true, status: true, indicador_id: true, data_conversao: true,
        telefone: true, whatsapp: true,
      },
    })
    if (!exists) throw errors.notFound('Lead não encontrado.')

    /*
     * Lead que JA TEM telefone fora da regra continua editavel — o mesmo
     * conserto feito no cadastro de cliente, pelo mesmo motivo: o formulario
     * reenvia o telefone que ninguem tocou, e a recusa travava mudar estagio,
     * observacao ou proxima acao. Medido em producao em 08/10/2026: 7 leads,
     * um deles na DRIVE RASTREAMENTO. Ver `semTelefoneQueNaoMudou`.
     */
    const corpo = semTelefoneQueNaoMudou(
      (req.body ?? {}) as Record<string, unknown>,
      exists as unknown as Record<string, unknown>
    )
    const input = padronizarCaixa(baseSchema.partial().parse(corpo), CAIXA_DO_LEAD)
    const data: Record<string, unknown> = { updated_at: new Date() }
    for (const f of CAMPOS_EDITAVEIS_DO_LEAD) {
      if (f in input) data[f] = input[f]
    }
    if ('veiculo_quantidade' in input && input.veiculo_quantidade !== undefined) data.veiculo_quantidade = Number(input.veiculo_quantidade)
    if ('valor_estimado' in input && input.valor_estimado !== undefined) data.valor_estimado = Number(input.valor_estimado)
    // O vendedor nao passa o lead dele para outro: distribuir e da gestao.
    if (req.auth?.perfil === 'vendedor') delete input.vendedor_id
    if ('vendedor_id' in input) {
      await exigirUsuarioDoTenant(input.vendedor_id, BigInt(tid(req)))
      data.vendedor_id = toBigIntOrNull(input.vendedor_id)
    }
    if ('proxima_acao' in input) data.proxima_acao = input.proxima_acao ? new Date(input.proxima_acao) : null
    if ('estagio' in input) {
      data.status = input.estagio === 'ganho' ? 'convertido' : input.estagio === 'perdido' ? 'descartado' : 'novo'
    }
    Object.assign(data, await indicacaoNaEdicao(tenantId, exists, input, data.status as string | undefined))

    const lead = await prisma.client_leads.update({ where: { id }, data })
    success(res, lead, 'Lead atualizado.')
  } catch (e) { next(e) }
})

// ============================================================
// POST /leads/:id/transition - move estagio
// ============================================================
const transitionSchema = z.object({
  estagio: ESTAGIO,
  motivo_perda: MOTIVO_PERDA.optional().nullable(),
  motivo_detalhe: z.string().optional().nullable(),
})

leadsRouter.post('/leads/:id/transition', async (req, res, next) => {
  try {
    const id = BigInt(Number(req.params.id))
    const tenantId = BigInt(tid(req))
    const exists = await prisma.client_leads.findFirst({ where: { id, tenant_id: tenantId }, select: { id: true, indicador_id: true } })
    if (!exists) throw errors.notFound('Lead não encontrado.')
    const input = transitionSchema.parse(req.body ?? {})

    const data: Record<string, unknown> = {
      estagio: input.estagio,
      status: input.estagio === 'ganho' ? 'convertido' : input.estagio === 'perdido' ? 'descartado' : 'novo',
      updated_at: new Date(),
    }
    if (input.estagio === 'perdido') {
      data.motivo_perda = input.motivo_perda ?? null
      data.motivo_detalhe = input.motivo_detalhe ?? null
    }
    if (input.estagio === 'ganho') {
      Object.assign(data, await camposDaConversao(tenantId, exists.indicador_id, new Date()))
    }

    const lead = await prisma.client_leads.update({ where: { id }, data })
    success(res, lead, 'Estagio atualizado.')
  } catch (e) { next(e) }
})

/**
 * O VEICULO DO LEAD, para a conversao parar de joga-lo fora.
 *
 * `client_leads` guarda placa, marca, modelo, ano, tipo e cor desde que
 * existe — a tela do funil pergunta os seis. A conversao copiava nome,
 * documento, telefone, endereco e valor, e DESCARTAVA o veiculo: o vendedor
 * digitava a placa na proposta e alguem a digitava de novo, noutra tela,
 * olhando o mesmo papel. Nada acusava, porque "Lead convertido em cliente"
 * tambem era verdade sem a placa.
 *
 * Sem placa nao devolve nada: lead de quem ainda nao disse qual e o carro
 * continua convertendo igual, e o cliente nasce sem veiculo.
 *
 * `veiculo_modelo` e recortado porque as duas colunas tem tamanhos
 * diferentes — 255 no funil, 100 em `vehicles.modelo`. Sem o recorte, um
 * modelo longo faria o Prisma recusar a transacao inteira e a conversao
 * passaria a falhar por causa de um campo de apoio.
 */
function veiculoDoLead(lead: {
  veiculo_placa: string | null
  veiculo_marca: string | null
  veiculo_modelo: string | null
  veiculo_ano: string | null
  veiculo_tipo: string | null
  veiculo_cor: string | null
}): Record<string, unknown> | undefined {
  if (!temPlaca({ placa: lead.veiculo_placa })) return undefined
  return {
    placa: lead.veiculo_placa,
    marca: lead.veiculo_marca ?? undefined,
    modelo: lead.veiculo_modelo?.slice(0, 100) ?? undefined,
    ano_fabricacao: lead.veiculo_ano ?? undefined,
    tipo_veiculo: lead.veiculo_tipo ?? undefined,
    cor: lead.veiculo_cor ?? undefined,
  }
}

// ============================================================
// POST /leads/:id/convert - converte em client (cria registro em clients)
// ============================================================
leadsRouter.post('/leads/:id/convert', async (req, res, next) => {
  try {
    const id = BigInt(Number(req.params.id))
    const tenantId = BigInt(tid(req))
    const lead = await prisma.client_leads.findFirst({ where: { id, tenant_id: tenantId } })
    if (!lead) throw errors.notFound('Lead não encontrado.')
    if (lead.client_id) {
      const existing = await prisma.clients.findFirst({ where: { id: lead.client_id, tenant_id: tenantId } })
      if (existing) {
        success(res, { client: existing, lead }, 'Lead já convertido.')
        return
      }
    }

    // ─── UMA TRANSACAO, E O MESMO CADASTRO DE CLIENTE DE SEMPRE ────────
    //
    // Eram duas escritas soltas: criava o cliente, depois marcava o lead. Se a
    // segunda falhasse, o cliente existia e o lead continuava aberto — e
    // converter de novo criaria um SEGUNDO cliente para a mesma pessoa, porque
    // a guarda de "ja convertido" depende justamente do `client_id` que a
    // escrita perdida gravaria.
    //
    // E o cliente nascia PIOR do que pelo cadastro normal: sem codigo de
    // indicacao (a pagina publica `/portal/indique/:code` depende dele), sem
    // linha de historico e sem o registro da venda do vendedor que trouxe o
    // negocio. Agora passa por `clients.service.criarNaTransacao`, que e o
    // mesmo caminho do cadastro — inclusive os padroes comerciais da empresa.
    const conversao = await camposDaConversao(tenantId, lead.indicador_id, new Date())
    const client = await prisma.$transaction(async (tx) => {
      const criado = await criarClienteNaTransacao(tx, {
        nome: lead.nome,
        cpf_cnpj: lead.cpf_cnpj ?? undefined,
        telefone: lead.telefone ?? undefined,
        whatsapp: lead.whatsapp ?? undefined,
        email: lead.email ?? undefined,
        endereco: lead.endereco ?? undefined,
        cidade: lead.cidade ?? undefined,
        estado: lead.estado ?? undefined,
        cep: lead.cep ?? undefined,
        valor_mensal: lead.valor_estimado ?? undefined,
        vendedor_id: lead.vendedor_id ?? undefined,
        modelo_contrato: lead.plano ?? undefined,
        tipo_cadastro: 'completo',
        veiculo: veiculoDoLead(lead),
      }, Number(tenantId), usuarioAtual(req))

      await tx.client_leads.update({
        where: { id },
        data: {
          estagio: 'ganho',
          status: 'convertido',
          client_id: criado.id,
          ...conversao,
          updated_at: new Date(),
        },
      })

      return criado
    })

    success(res, { client, lead_id: Number(id), client_id: Number(client.id) }, 'Lead convertido em cliente.', 201)
  } catch (e) { next(e) }
})

// ============================================================
// DELETE /leads/:id
// ============================================================
leadsRouter.delete('/leads/:id', async (req, res, next) => {
  try {
    const id = BigInt(Number(req.params.id))
    const tenantId = BigInt(tid(req))
    const removidos = await prisma.client_leads.deleteMany({ where: { id, tenant_id: tenantId } })
    // 404 quando nada foi apagado: id inexistente OU de outra empresa, com a
    // mesma resposta. Antes devolvia 200 "removido" sem ter removido nada.
    if (removidos.count === 0) throw errors.notFound('Registro não encontrado.')
    success(res, null, 'Lead removido.')
  } catch (e) { next(e) }
})
