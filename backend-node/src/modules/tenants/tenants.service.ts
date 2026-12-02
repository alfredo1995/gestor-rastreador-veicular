import { createHash, randomBytes } from 'node:crypto'
import { motivoDeSenhaFraca } from '../../core/senha.js'
import { agoraParaRevogacao } from '../../middleware/auth.js'
import bcrypt from 'bcrypt'
import type { Prisma } from '@prisma/client'
import type { z } from 'zod'
import { createSchema } from './tenants.schema.js'
import { provisionarPadroes } from './padroes-da-empresa.js'
import { prisma } from '../../config/database.js'
import { maybeEncrypt, maybeDecrypt } from '../../core/crypto.js'
import { env } from '../../config/env.js'
import { errors } from '../../core/response.js'
import { contem, igual } from '../../core/busca.js'
import { TraccarClientFactory } from '../../services/tracking/traccar-client-factory.js'

/**
 * Campos sensiveis cifrados antes de gravar (paridade com PHP).
 */
const ENCRYPTED_FIELDS = [
  'api_email', 'api_senha', 'api_token',
  'integ_whatsapp_token',
  'integ_billing_token',
  'integ_smtp_senha',
  'integ_sms_token',
] as const

function encryptSensitive<T extends Record<string, unknown>>(data: T): T {
  const out: Record<string, unknown> = { ...data }
  for (const f of ENCRYPTED_FIELDS) {
    const v = out[f]
    if (typeof v === 'string' && v !== '') {
      out[f] = maybeEncrypt(v, env.APP_KEY)
    }
  }
  return out as T
}

export interface ListTenantsParams {
  page: number
  per_page: number
  search?: string
  status?: string
}

export async function list(params: ListTenantsParams) {
  const where: Prisma.tenantsWhereInput = {}
  if (params.search) {
    where.OR = [
      { empresa_nome: contem(params.search) },
      { cnpj: contem(params.search) },
      { email: contem(params.search) },
    ]
  }
  if (params.status) {
    where.status = params.status as 'ativo' | 'suspenso' | 'cancelado' | 'inativo'
  }

  const [total, items] = await prisma.$transaction([
    prisma.tenants.count({ where }),
    prisma.tenants.findMany({
      where,
      orderBy: { empresa_nome: 'asc' },
      skip: (params.page - 1) * params.per_page,
      take: params.per_page,
      include: {
        platform_plan: {
          select: { id: true, nome: true, plataforma: true, max_veiculos: true, valor: true, sob_consulta: true },
        },
      },
    }),
  ])

  // Counts por tenant: para listagem de poucos tenants (super_admin),
  // counts paralelos sao mais simples e claros que groupBy.
  const enriched = await Promise.all(
    items.map(async (t) => {
      const [users_count, clients_count, vehicles_count] = await prisma.$transaction([
        prisma.users.count({ where: { tenant_id: t.id, status: 'ativo' } }),
        prisma.clients.count({ where: { tenant_id: t.id } }),
        prisma.vehicles.count({ where: { tenant_id: t.id } }),
      ])
      return prepararParaEdicao({
        ...t,
        plano_nome: t.platform_plan?.nome ?? null,
        plataforma: t.platform_plan?.plataforma ?? null,
        max_veiculos: t.platform_plan?.max_veiculos ?? null,
        plano_valor: t.platform_plan?.valor ?? null,
        // "Sob consulta" e "de graca" sao coisas diferentes, e a coluna `valor`
        // guarda ZERO nos dois casos. Sem este campo a tela imprime
        // "R$ 0.00/mes" para a faixa acima de 10.000 placas, que e a mais cara
        // do catalogo — e quem le conclui que a maior empresa do sistema nao
        // paga nada. `platform_plans.sob_consulta` existe desde a v6.5.0
        // justamente porque "marcar e diferente de gravar zero".
        plano_sob_consulta: Boolean(t.platform_plan?.sob_consulta),
        users_count,
        clients_count,
        vehicles_count,
      })
    })
  )

  return { items: enriched, total }
}

export async function findById(id: number) {
  const tenant = await prisma.tenants.findUnique({ where: { id: BigInt(id) } })
  if (!tenant) throw errors.notFound('Empresa não encontrada.')
  return tenant
}

/**
 * Redefine a senha de um usuario de UMA empresa, pelo super_admin.
 *
 * Existe porque a senha e hash bcrypt de mao unica: nem o super_admin consegue
 * ler a senha atual de um admin de empresa para "conferir na tela". Quando esse
 * admin perde o acesso, a unica saida e gravar uma senha NOVA. Antes disso so
 * dava para redefinir de dentro da propria empresa (rota `/users`, perfil
 * admin), e o super_admin ficava sem meio de destravar um cliente.
 *
 * O `where` amarra `id` E `tenant_id`: o super_admin so mexe em usuario que
 * pertence AQUELA empresa. Assim esta rota nunca alcanca outra conta
 * super_admin (tenant_id nulo) nem um usuario de outra empresa por id trocado.
 */
export async function resetarSenhaDeUsuario(tenantId: number, userId: number, senha: string) {
  const alvo = await prisma.users.findFirst({
    where: { id: BigInt(userId), tenant_id: BigInt(tenantId) },
    select: { id: true, email: true, nome: true },
  })
  if (!alvo) throw errors.notFound('Usuário não encontrado nesta empresa.')

  // Mesma politica do cadastro de usuario: a senha nao pode conter o proprio
  // e-mail/nome nem ser fraca. Recusar aqui evita gravar uma senha que o
  // proprio login depois rejeitaria por politica.
  const motivo = motivoDeSenhaFraca(senha, { email: alvo.email, nome: alvo.nome })
  if (motivo) throw errors.unprocessable(motivo)

  await prisma.users.update({
    where: { id: BigInt(userId) },
    data: {
      senha: await bcrypt.hash(senha, 12),
      // Senha nova derruba as sessoes antigas: um token vazado dessa conta para
      // de renovar por `/auth/refresh`. Mesma razao de users.service.ts.
      sessoes_validas_apos: agoraParaRevogacao(),
      // Libera o login de conta importada, que nascia com este flag em 1.
      must_change_password: 0,
      updated_at: new Date(),
    },
  })
  return { id: Number(alvo.id), email: alvo.email }
}

/**
 * Campos que NUNCA voltam para o navegador em texto claro. No lugar do valor
 * vai um booleano dizendo se existe algo gravado.
 */
const SEGREDOS = [
  'api_senha', 'api_token',
  'integ_whatsapp_token', 'integ_billing_token', 'integ_smtp_senha', 'integ_sms_token',
] as const

/** Identificadores que o operador PRECISA ver e editar — decifrados na leitura. */
const IDENTIFICADORES = ['api_email', 'integ_smtp_usuario'] as const

/**
 * Prepara a empresa para a tela de edicao.
 *
 * Antes disto a leitura devolvia os campos como estao no banco, ou seja com o
 * prefixo `ENC:` e o texto cifrado. Dois estragos:
 *
 *   1. O campo Email aparecia preenchido com "ENC:mSlwgAEplSRY..." — o operador
 *      nao via a credencial e nao tinha como corrigi-la.
 *   2. O botao "Testar Conexao" mandava esse texto cifrado como email e senha
 *      para a plataforma, que respondia com erro de permissao. O sintoma
 *      ("Falhou - Perfil sem permissao") acusava a conta, quando o problema era
 *      a credencial nunca ter sido decifrada.
 *
 * Identificador (email/usuario) volta decifrado, porque e o que se confere na
 * tela. Senha e token NAO voltam nunca: a tela mostra se existe algo gravado e
 * so envia valor novo quando alguem digita um. Mandar segredo para o navegador
 * para depois ele devolver igual e risco sem beneficio.
 */
export function prepararParaEdicao<T extends Record<string, unknown>>(tenant: T): T {
  const saida: Record<string, unknown> = { ...tenant }

  for (const campo of IDENTIFICADORES) {
    const v = saida[campo]
    if (typeof v === 'string' && v) saida[campo] = maybeDecrypt(v, env.APP_KEY)
  }

  for (const campo of SEGREDOS) {
    const v = saida[campo]
    saida[`${campo}_definido`] = typeof v === 'string' && v.length > 0
    saida[campo] = ''
  }

  return saida as T
}

/**
 * Remove da resposta o material de autenticacao do portal.
 *
 * O hash nao permite autenticar — a API compara o SHA-256 do token recebido,
 * e achar a preimagem de um token aleatorio de 32 bytes nao e viavel. Mas nao
 * ha motivo para publicar artefato de seguranca: se um dia o token for gerado
 * mais curto, o hash exposto vira material para quebra offline. O texto puro
 * ja nao fica guardado (ver generatePortalToken); a coluna so aparece aqui
 * por vir do `findUnique` sem `select`.
 */
function semSegredosDoPortal<T extends Record<string, unknown>>(tenant: T) {
  const { portal_api_token, portal_api_token_hash, ...resto } = tenant
  void portal_api_token
  void portal_api_token_hash
  return resto
}

export async function show(id: number) {
  const completo = await findById(id)
  const tenant = semSegredosDoPortal(completo)
  const [usersCount, clientsCount, vehiclesCount, users] = await prisma.$transaction([
    prisma.users.count({ where: { tenant_id: BigInt(id), status: 'ativo' } }),
    prisma.clients.count({ where: { tenant_id: BigInt(id) } }),
    prisma.vehicles.count({ where: { tenant_id: BigInt(id) } }),
    prisma.users.findMany({
      where: { tenant_id: BigInt(id) },
      orderBy: { nome: 'asc' },
      select: { id: true, nome: true, email: true, perfil: true, status: true, last_login: true },
    }),
  ])
  return prepararParaEdicao({
    ...tenant,
    users_count: usersCount,
    clients_count: clientsCount,
    vehicles_count: vehiclesCount,
    users,
  })
}

/**
 * Sai do `createSchema`, e nao de uma lista escrita a mao: a interface anterior
 * era a copia do meio, e foi por ela que `site` e `dns_rastor` se perderam
 * mesmo depois de entrarem no schema.
 */
export type CreateTenantInput = z.infer<typeof createSchema>

/**
 * As razoes para NAO criar a empresa, reunidas.
 *
 * Ficam separadas do ato de criar pelo mesmo motivo da comissao de ativacao
 * (v6.8.26): intercaladas com a criacao, a ultima recusa acabava a trinta
 * linhas da primeira, e a funcao estourava o teto de complexidade.
 */
async function recusarSeJaExiste(input: CreateTenantInput) {
  const exists = await prisma.tenants.findUnique({ where: { cnpj: input.cnpj } })
  if (exists) throw errors.unprocessable('CNPJ já cadastrado.', { cnpj: ['Este CNPJ já esta em uso.'] })

  const emailEmUso = await prisma.users.findFirst({
    where: { email: igual(input.admin_email) },
    select: { id: true },
  })
  if (emailEmUso) {
    throw errors.unprocessable('E-mail do admin já esta em uso.', {
      admin_email: [
        // O endereco vai ECOADO de proposito. O formulario tem DOIS campos de
        // e-mail, e em 03/09/2026 a mensagem sem o valor levou a conferir o
        // e-mail errado duas vezes seguidas. Dizer qual endereco foi recusado
        // acaba com a duvida — e e o que a propria pessoa acabou de digitar.
        `Já existe um usuário com o e-mail ${input.admin_email}. ` +
        'O e-mail do admin e único em TODO o sistema, e não so nesta empresa: ' +
        'escolha outro endereço.',
      ],
    })
  }
}

/**
 * Os pacotes escolhidos existem, e sao do modulo que dizem ser?
 *
 * Roda ANTES da transacao, de proposito: recusar aqui e barato e nao deixa a
 * empresa meio criada — o mesmo criterio de `recusarSenhaDoAdmin`.
 *
 * `pacote_id` nulo e valido e significa AVULSO (paga por unidade, sem
 * franquia), como em `POST /admin/assinaturas`. So o id que aponta para um
 * pacote de OUTRO modulo e recusado: gravar isso daria uma assinatura de
 * WhatsApp cobrando pela tabela de NF-e, e o erro so apareceria no fechamento
 * do mes.
 */
async function conferirModulos(input: CreateTenantInput) {
  const escolhidos = input.modulos ?? []
  if (!escolhidos.length) return

  const repetidos = escolhidos
    .map((m) => m.modulo)
    .filter((m, i, todos) => todos.indexOf(m) !== i)
  if (repetidos.length) {
    // `tenant_assinaturas` tem unico parcial em (tenant_id, modulo) para as
    // ativas. Sem esta conferencia, a segunda linha estouraria a transacao
    // inteira e a empresa nao seria criada — com uma mensagem do banco.
    throw errors.unprocessable('Modulo repetido na lista.', {
      modulos: [`Cada modulo so pode ser contratado uma vez: ${[...new Set(repetidos)].join(', ')}.`],
    })
  }

  const ids = escolhidos.map((m) => m.pacote_id).filter((id): id is number => !!id)
  if (!ids.length) return

  const pacotes = await prisma.catalogo_pacotes.findMany({
    where: { id: { in: ids.map((id) => BigInt(id)) } },
    select: { id: true, modulo: true, nome: true },
  })
  const porId = new Map(pacotes.map((p) => [String(p.id), p]))

  for (const escolha of escolhidos) {
    if (!escolha.pacote_id) continue
    const pacote = porId.get(String(escolha.pacote_id))
    if (!pacote) {
      throw errors.unprocessable('Pacote não encontrado.', {
        modulos: [`O pacote ${escolha.pacote_id} (${escolha.modulo}) não existe.`],
      })
    }
    if (pacote.modulo !== escolha.modulo) {
      throw errors.unprocessable('Pacote de outro modulo.', {
        modulos: [`O pacote "${pacote.nome}" e do modulo ${pacote.modulo}, não de ${escolha.modulo}.`],
      })
    }
  }
}

/**
 * As assinaturas nascem JUNTO da empresa, na MESMA transacao.
 *
 * Fora dela, uma falha aqui deixaria a empresa criada e os modulos nao — e o
 * operador, que escolheu tudo numa tela so, nao teria como saber quais
 * entraram. Ou a empresa nasce inteira, ou nao nasce. Por isso recebe o `tx`,
 * e nao o `prisma`.
 *
 * Extraida de `create` para caber no teto de linhas, e nao para o teto subir.
 */
async function contratarModulos(
  tx: Pick<typeof prisma, 'tenant_assinaturas'>,
  tenantId: bigint,
  escolhidos: NonNullable<CreateTenantInput['modulos']>,
) {
  if (!escolhidos.length) return

  const agora = new Date()
  await tx.tenant_assinaturas.createMany({
    data: escolhidos.map((m) => ({
      tenant_id: tenantId,
      modulo: m.modulo,
      pacote_id: m.pacote_id ? BigInt(m.pacote_id) : null,
      valor_negociado: m.valor_negociado ?? null,
      status: 'ativo',
      // A vigencia comeca hoje: e o dia em que a empresa passou a ter o
      // modulo. Datar de outro jeito faria o uso do mes ser medido numa janela
      // que nao corresponde ao que foi contratado.
      inicio: agora,
      observacao: 'Contratado no cadastro da empresa.',
      created_at: agora,
      updated_at: agora,
    })),
  })
}

/**
 * O primeiro login da empresa, dentro da mesma transacao.
 *
 * Extraida de `create` para caber no teto de linhas, e nao para o teto subir —
 * mesmo criterio da v6.8.27. Fica ao lado de `contratarModulos` porque as duas
 * sao "o que mais nasce junto da empresa".
 */
async function criarAdmin(
  tx: Pick<typeof prisma, 'users'>,
  tenantId: bigint,
  input: CreateTenantInput,
) {
  const agora = new Date()
  return tx.users.create({
    data: {
      tenant_id: tenantId,
      nome: input.admin_nome,
      email: input.admin_email,
      senha: await bcrypt.hash(input.admin_senha, 12),
      perfil: 'admin',
      status: 'ativo',
      created_at: agora,
      updated_at: agora,
    },
  })
}

export async function create(input: CreateTenantInput) {
  await recusarSeJaExiste(input)
  await conferirModulos(input)

  const tenantData = encryptSensitive({
    empresa_nome: input.empresa_nome,
    nome_fantasia: input.nome_fantasia ?? null,
    cnpj: input.cnpj,
    email: input.email,
    telefone: input.telefone ?? null,
    endereco: input.endereco ?? null,
    numero: input.numero ?? null,
    complemento: input.complemento ?? null,
    bairro: input.bairro ?? null,
    cep: input.cep ?? null,
    cidade: input.cidade ?? null,
    estado: input.estado ?? null,
    site: input.site ?? null,
    dns_rastor: input.dns_rastor ?? null,
    plano: input.plano ?? 'basico',
    platform_plan_id: input.platform_plan_id ? BigInt(input.platform_plan_id) : null,
    status: 'ativo' as const,
    // Ver `empresa.catalogo.ts`, campo `modo_operacao`: API e o padrao desde
    // 01/10/2026. Quem quer manual escolhe manual.
    modo_operacao: input.modo_operacao ?? 'api',
    api_plataforma: input.api_plataforma ?? null,
    api_url: input.api_url ?? null,
    api_porta: input.api_porta ?? null,
    api_email: input.api_email ?? null,
    api_senha: input.api_senha ?? null,
    api_token: input.api_token ?? null,
    api_verify_tls: input.api_verify_tls ?? 1,
    // Sem padrao, e essa e a decisao: `?? 15` ou `?? 0` fariam o cadastro
    // AFIRMAR um combinado que ninguem fez, e "dia 15" na tela e
    // indistinguivel de "dia 15 acordado com o cliente". Nulo mostra "nao
    // informado", que e a verdade sobre empresa cadastrada as pressas.
    faturamento_dia: input.faturamento_dia ?? null,
    faturamento_emite_nota: input.faturamento_emite_nota ?? null,
    created_at: new Date(),
    updated_at: new Date(),
  })

  // Fora da transacao, de proposito: recusar aqui e barato e nao deixa a
  // empresa meio criada. O resto da politica de senha ja rodou no schema da
  // rota; o que so pode ser conferido com o corpo inteiro e a senha conter o
  // proprio nome ou e-mail do admin.
  recusarSenhaDoAdmin(input)

  const criado = await prisma.$transaction(async (tx) => {
    const tenant = await tx.tenants.create({ data: tenantData })

    const admin = await criarAdmin(tx, tenant.id, input)
    await contratarModulos(tx, tenant.id, input.modulos ?? [])

    return { ...tenant, admin }
  })

  // A REGUA E O MODELO DE CONTRATO, fora da transacao de proposito.
  //
  // Ate 18/09/2026 a empresa nascia sem os dois, e o primeiro dia de uso era
  // mudo: nada a gerar em Contratos, nenhum aviso ao inadimplente. Os padroes
  // existiam so nos seeds rodados a mao.
  //
  // Fora da transacao porque um padrao que falha nao pode impedir a empresa de
  // existir — dentro dela, um erro ao ler o modelo de contrato responderia 500
  // ao cadastro. `provisionarPadroes` nao lanca; registra no log.
  await provisionarPadroes(criado.id)

  return criado
}

/**
 * O que a EDICAO aceita.
 *
 * Exportada para `tenants.campos.test.ts`: campo que a edicao grava e a criacao
 * nao aceita e um campo que a pessoa preenche no cadastro e perde sem aviso.
 * Aconteceu duas vezes — `bairro`/`cep`, e depois `site`/`dns_rastor`.
 */
export const UPDATABLE_FIELDS = [
  'empresa_nome', 'nome_fantasia', 'cnpj', 'email', 'telefone', 'endereco',
  'numero', 'complemento',
  'bairro', 'cidade', 'estado', 'cep', 'logo', 'plano', 'site', 'dns_rastor',
  'platform_plan_id', 'status', 'modo_operacao',
  'faturamento_dia', 'faturamento_emite_nota',
  'api_plataforma', 'api_url', 'api_porta', 'api_email', 'api_senha', 'api_token',
  'api_verify_tls',
  'integ_whatsapp_url', 'integ_whatsapp_token', 'integ_whatsapp_session',
  'integ_billing_tipo', 'integ_billing_url', 'integ_billing_token',
  'integ_smtp_host', 'integ_smtp_porta', 'integ_smtp_usuario', 'integ_smtp_senha',
  'integ_smtp_criptografia', 'integ_smtp_remetente',
  'integ_sms_provedor', 'integ_sms_url', 'integ_sms_token', 'integ_sms_remetente',
] as const

/**
 * COLUNA INT QUE A TELA PREENCHE, NUMA ROTA QUE NAO PASSA POR ZOD.
 *
 * `PUT /admin/tenants/:id` entrega `req.body` cru ao service — nao ha schema
 * de edicao. O <select> manda STRING ('15', ou '' quando ninguem escolheu), e
 * string em coluna Int faz o Prisma estourar 500, que a tela mostra como
 * "instabilidade" ao salvar QUALQUER campo da empresa. O 422 educado nao
 * existe aqui.
 *
 * '' vira NULO de proposito, e nao 0: zero em `faturamento_emite_nota`
 * significa "combinado que NAO emite nota", que e uma afirmacao diferente de
 * "ninguem informou".
 */
const NUMERICOS_SEM_ZOD = ['faturamento_dia', 'faturamento_emite_nota'] as const

const numeroOuNulo = (bruto: unknown): number | null => {
  const numero = Number(bruto)
  return bruto === '' || bruto == null || Number.isNaN(numero) ? null : numero
}

export async function update(id: number, input: Record<string, unknown>) {
  await findById(id)

  const data: Record<string, unknown> = {}
  for (const f of UPDATABLE_FIELDS) {
    if (!(f in input)) continue

    // Segredo em branco significa "nao mexi neste campo", nunca "apague".
    // A tela nao recebe mais senha e token (prepararParaEdicao), entao ela
    // devolve string vazia neles ao salvar qualquer outra coisa — sem esta
    // guarda, editar o telefone da empresa apagaria a credencial da
    // plataforma e a proxima sincronizacao falharia sem explicacao.
    if ((SEGREDOS as readonly string[]).includes(f) && (input[f] === '' || input[f] === null)) continue

    data[f] = input[f]
  }
  for (const campo of NUMERICOS_SEM_ZOD) {
    if (campo in data) data[campo] = numeroOuNulo(data[campo])
  }

  if (typeof data.platform_plan_id === 'number') {
    data.platform_plan_id = BigInt(data.platform_plan_id)
  } else if (data.platform_plan_id == null) {
    delete data.platform_plan_id
  }

  const encrypted = encryptSensitive(data)
  encrypted.updated_at = new Date()

  const atualizado = await prisma.tenants.update({ where: { id: BigInt(id) }, data: encrypted })
  // Credencial ou modo da plataforma podem ter mudado: o proximo uso rele.
  TraccarClientFactory.invalidar(id)
  return atualizado
}

export async function softDelete(id: number) {
  await findById(id)
  return prisma.tenants.update({
    where: { id: BigInt(id) },
    data: { status: 'inativo', updated_at: new Date() },
  })
}

export async function generatePortalToken(id: number) {
  await findById(id)
  const token = randomBytes(32).toString('hex')
  const hash = createHash('sha256').update(token).digest('hex')

  const tenant = await prisma.tenants.update({
    where: { id: BigInt(id) },
    data: { portal_api_token: null, portal_api_token_hash: hash, updated_at: new Date() },
  })

  return {
    portal_api_token: token,
    aviso: 'Este token nao sera mostrado novamente. Guarde agora.',
    tenant,
  }
}

export async function stats() {
  const [tenants_ativos, tenants_inativos, total_usuarios, total_clientes, total_veiculos, total_planos] =
    await prisma.$transaction([
      prisma.tenants.count({ where: { status: 'ativo' } }),
      prisma.tenants.count({ where: { status: 'inativo' } }),
      prisma.users.count({ where: { status: 'ativo' } }),
      prisma.clients.count(),
      prisma.vehicles.count(),
      prisma.platform_plans.count({ where: { status: 'ativo' } }),
    ])
  return { tenants_ativos, tenants_inativos, total_usuarios, total_clientes, total_veiculos, total_planos }
}

/**
 * Recusa senha de admin que contenha o proprio nome ou e-mail dele.
 *
 * Funcao propria, e nao um `if` dentro de `create`: o resto da politica ja
 * rodou no schema da rota, e o que so pode ser conferido com o corpo inteiro
 * e a relacao entre a senha e a conta — no Zod um campo nao enxerga os irmaos
 * dele. Manter isto separado tambem respeita o teto de complexidade sem subir
 * o teto, que e a regra deste repositorio.
 */
function recusarSenhaDoAdmin(input: { admin_senha: string; admin_email: string; admin_nome: string }) {
  const motivo = motivoDeSenhaFraca(input.admin_senha, {
    email: input.admin_email,
    nome: input.admin_nome,
  })
  if (motivo) throw errors.unprocessable(motivo, { admin_senha: [motivo] })
}
