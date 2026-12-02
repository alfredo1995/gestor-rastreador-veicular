import type { Prisma } from '@prisma/client'
import { prisma } from '../../config/database.js'
import { errors } from '../../core/response.js'
import { temChip, chipDoRastreadorSchema, recusarChipJaExistente, gravarChipDoRastreador } from '../chips/chip-do-rastreador.js'
import { statusCounts } from '../../core/status-counts.js'
import {
  agruparCampo,
  chaveCrua,
  condicaoDoGrupo as condicaoDoGrupoGenerica,
  GRUPO_VAZIO,
  type DelegadoAgrupavel,
  type Grupo,
} from '../../core/facetas.js'
import { exigirChipDoTenant, exigirModeloDeRastreadorVisivel } from '../../core/vinculos.js'

/**
 * `com_chip` NAO esta aqui, e e de proposito.
 *
 * Quem sabe se o aparelho tem chip e `chips.device_id` — com unico no banco
 * (`uk_chips_device`), um chip por rastreador. `devices.com_chip` e o espelho
 * disso, mantido por `chips/chips.vinculo.ts` ao vincular e desvincular, e
 * pela sincronizacao.
 *
 * Ate 18/09/2026 ele tambem era EDITAVEL no formulario de rastreadores (havia
 * um select "Com Chip" na tela). Duas fontes da verdade para o mesmo fato, e
 * uma delas escrita a mao: dava para marcar "com chip" num aparelho sem chip
 * nenhum, e desmarcar um que tinha. Quem conferisse estoque pela coluna veria
 * uma conta que nao fecha com a lista de chips — e as duas telas estariam
 * "certas", cada uma lendo a sua fonte.
 */
const FILLABLE = [
  'imei', 'identificador', 'device_model_id', 'modelo', 'fabricante',
  'tecnologia', 'comodato', 'fornecedor', 'data_compra', 'valor',
  'contingencia', 'lote', 'observacoes',
  // Bloco tecnico que a sincronizacao traz da plataforma. Editavel aqui
  // porque a instalacao feita fora da plataforma tambem precisa registrar
  // tecnico, local e data.
  'tecnico', 'local_instalacao', 'data_instalacao', 'info_instalacao',
  'central', 'contato_central', 'acionar_pr', 'info_complementar',
  'consumo_km_l',
] as const

const UPDATABLE = [...FILLABLE, 'status'] as const

function pickFields<K extends string>(input: Record<string, unknown>, fields: readonly K[]): Record<K, unknown> {
  const out = {} as Record<K, unknown>
  for (const f of fields) {
    if (f in input) out[f] = input[f]
  }
  return out
}

function toBool01(v: unknown): number {
  if (v == null || v === '' || v === '0' || v === 'nao' || v === false) return 0
  return 1
}

function coerceTypes(data: Record<string, unknown>): void {
  if ('comodato' in data) data.comodato = toBool01(data.comodato)
  if (data.device_model_id && typeof data.device_model_id === 'number') {
    data.device_model_id = BigInt(data.device_model_id)
  }
  if (data.data_compra && typeof data.data_compra === 'string') {
    data.data_compra = new Date(data.data_compra)
  }
  if (data.data_instalacao && typeof data.data_instalacao === 'string') {
    data.data_instalacao = new Date(data.data_instalacao)
  }
  // Campo de data limpo no formulario chega como string vazia, que o Prisma
  // recusa para coluna DATE.
  if (data.data_compra === '') data.data_compra = null
  if (data.data_instalacao === '') data.data_instalacao = null
  if (data.consumo_km_l === '') data.consumo_km_l = null
}

// -------------------- FILTRO POR FABRICANTE E MODELO --------------------
//
// A maquinaria de agrupamento (por que TRACKMAX e TRACK MAX viram um grupo so,
// e por que TRACMAX nao) vive em core/facetas.ts, compartilhada com as demais
// listagens que filtram por texto livre. Aqui fica so o que e do rastreador:
// quais campos ganham seletor e como eles entram no `where`.

/**
 * Campos que ganham seletor acima da tabela.
 *
 * `status` entra junto por conveniencia de quem opera: os cartoes contadores
 * ja filtram por ele, mas quem esta com fabricante e modelo escolhidos espera
 * fechar o recorte na mesma fileira, sem subir ate os cartoes. Os dois
 * escrevem o MESMO parametro e por isso continuam em acordo — o status usa a
 * chave CRUA do banco, nao a normalizada dos campos de texto livre.
 */
export type CampoFacetado = 'fabricante' | 'modelo' | 'tecnologia' | 'status'
// `tecnologia` entrou em 25/08/2026, a pedido de quem opera. Ela e texto livre
// como fabricante e modelo — "4G", "4g" e "4G LTE" convivem na base —, e por
// isso passa pela mesma normalizacao, e nao por uma lista fixa.
const TEXTO_LIVRE = ['fabricante', 'modelo', 'tecnologia'] as const

/**
 * Derivado de `TEXTO_LIVRE`, e nao escrito de novo.
 *
 * Ate 25/08/2026 as duas funcoes de agrupamento repetiam
 * `'fabricante' | 'modelo'` a mao. Acrescentar um campo exigia lembrar de tres
 * lugares, e esquecer um deles daria erro de tipo — mas so no dia em que
 * alguem tentasse usar o campo novo.
 */
type CampoDeTextoLivre = (typeof TEXTO_LIVRE)[number]

const ROTULO_DO_STATUS: Record<string, string> = {
  livre: 'Livre', vinculado: 'Vinculado', estoque: 'Em estoque',
  bancada: 'Bancada', com_tecnico: 'Com tecnico',
  enviado_instalacao: 'Enviado para instalacao',
  instalado: 'Instalado', manutencao: 'Manutencao', cancelado: 'Cancelado',
}

// Reexportados: os testes deste modulo e o resto do sistema ja os buscavam
// aqui, e o caminho continua valendo depois da mudanca de casa.
export { chaveDoGrupo, GRUPO_VAZIO, agruparLinhas } from '../../core/facetas.js'
export type { Grupo, LinhaContada } from '../../core/facetas.js'
import { contem } from '../../core/busca.js'

/** Os grupos existentes num recorte, com quantos registros cada um tem. */
async function agrupar(campo: CampoDeTextoLivre, where: Prisma.devicesWhereInput): Promise<Grupo[]> {
  return agruparCampo(prisma.devices as unknown as DelegadoAgrupavel, campo, where)
}

/**
 * Condicao para "este campo pertence a este grupo". Os grupos se formam SEMPRE
 * no tenant inteiro: formados no recorte ja filtrado, o proprio filtro mudaria
 * a definicao do grupo que ele aplica.
 */
async function condicaoDoGrupo(
  campo: CampoDeTextoLivre,
  tenantId: number,
  chave: string
): Promise<Prisma.devicesWhereInput> {
  return condicaoDoGrupoGenerica(
    prisma.devices as unknown as DelegadoAgrupavel,
    campo,
    { tenant_id: BigInt(tenantId) },
    chave
  ) as Promise<Prisma.devicesWhereInput>
}

export interface FiltrosDeBusca {
  tenantId: number
  search?: string
  status?: string
  fabricante?: string
  modelo?: string
  tecnologia?: string
}

/**
 * O `where` da listagem. Os filtros entram num `AND` em vez de virarem chaves
 * soltas do objeto porque busca e grupo usam `OR` cada um — postos lado a
 * lado, o segundo apagaria o primeiro.
 *
 * `ignorar` serve as contagens dos seletores, que precisam do recorte SEM o
 * proprio filtro.
 */
async function montarWhere(
  p: FiltrosDeBusca,
  ignorar?: CampoFacetado
): Promise<Prisma.devicesWhereInput> {
  const where: Prisma.devicesWhereInput = { tenant_id: BigInt(p.tenantId) }
  const condicoes: Prisma.devicesWhereInput[] = []

  if (p.search) {
    condicoes.push({
      OR: [
        { imei: contem(p.search) },
        { identificador: contem(p.search) },
        { modelo: contem(p.search) },
        { fabricante: contem(p.search) },
        { fornecedor: contem(p.search) },
        { tecnologia: contem(p.search) },
        { tecnico: contem(p.search) },
        { local_instalacao: contem(p.search) },
      ],
    })
  }
  if (p.status && ignorar !== 'status') {
    where.status = p.status === GRUPO_VAZIO ? '' : p.status
  }

  for (const campo of TEXTO_LIVRE) {
    const chave = p[campo]
    if (!chave || campo === ignorar) continue
    condicoes.push(await condicaoDoGrupo(campo, p.tenantId, chave))
  }

  if (condicoes.length) where.AND = condicoes
  return where
}

/**
 * As opcoes dos dois seletores, ja contadas dentro do recorte atual.
 *
 * Cada lista ignora o proprio filtro e respeita os demais — e o que evita o
 * beco sem saida: com um fabricante escolhido, a lista de fabricantes continua
 * inteira (da para trocar), enquanto a de modelos mostra so os daquele
 * fabricante, com o numero que a listagem vai de fato devolver.
 */
export async function facets(p: FiltrosDeBusca) {
  const [fabricantes, modelos, tecnologias, status] = await Promise.all([
    montarWhere(p, 'fabricante').then((w) => agrupar('fabricante', w)),
    montarWhere(p, 'modelo').then((w) => agrupar('modelo', w)),
    montarWhere(p, 'tecnologia').then((w) => agrupar('tecnologia', w)),
    montarWhere(p, 'status')
      .then((w) => agruparCampo(prisma.devices as unknown as DelegadoAgrupavel, 'status', w, chaveCrua))
      .then((grupos) => grupos.map((g) => ({ ...g, rotulo: ROTULO_DO_STATUS[g.chave] ?? g.rotulo }))),
  ])
  return { fabricantes, modelos, tecnologias, status }
}

export interface ListParams extends FiltrosDeBusca {
  page: number
  per_page: number
}

export async function list(p: ListParams) {
  const where = await montarWhere(p)

  const [total, items, counts] = await Promise.all([
    prisma.devices.count({ where }),
    prisma.devices.findMany({
      where,
      orderBy: { created_at: 'desc' },
      skip: (p.page - 1) * p.per_page,
      take: p.per_page,
    }),
    statusCounts(prisma, 'devices', p.tenantId, ['estoque', 'instalado', 'manutencao', 'cancelado']),
  ])
  return { items, total, counts }
}

export async function findOrFail(id: number, tenantId: number) {
  const d = await prisma.devices.findFirst({
    where: { id: BigInt(id), tenant_id: BigInt(tenantId) },
  })
  if (!d) throw errors.notFound('Dispositivo não encontrado.')
  return d
}

export async function show(id: number, tenantId: number) {
  const device = await findOrFail(id, tenantId)
  const assignments = await prisma.$queryRaw`
    SELECT da.*, v.placa, v.modelo AS veiculo_modelo, c.nome AS client_nome
    FROM device_assignments da
    LEFT JOIN vehicles v ON v.id = da.vehicle_id AND v.tenant_id = da.tenant_id
    LEFT JOIN clients c ON c.id = v.client_id AND c.tenant_id = v.tenant_id
    WHERE da.device_id = ${BigInt(id)} AND da.tenant_id = ${BigInt(tenantId)}
    ORDER BY da.created_at DESC
  `
  /* O CHIP QUE ESTA DENTRO DESTE APARELHO.
   *
   * Entrou em 09/10/2026 com a ficha de leitura do rastreador. Sem ele, quem
   * abria a ficha para saber por que o aparelho nao comunica lia o cadastro
   * inteiro e nao achava a UNICA coisa que explica silencio de rastreador que
   * esta montado: a linha. `devices.com_chip` so responde sim/nao, e o
   * formulario deixou de edita-lo justamente por ser copia da verdade.
   *
   * Quem sabe e `chips.device_id`, com unico no banco (`uk_chips_device`) —
   * entao e um chip, nunca uma lista. Vem o que se LE numa ficha; `valor`,
   * `fornecedor` e `pacote_dados` sao da tela de Chips, e repeti-los aqui
   * convidaria a corrigir o chip pela tela do rastreador. */
  const chip = await prisma.chips.findFirst({
    where: { device_id: BigInt(id), tenant_id: BigInt(tenantId) },
    select: {
      id: true, iccid: true, numero: true, telefone: true, linha: true,
      operadora: true, apn: true, status: true,
    },
  })
  return { ...device, assignments, chip }
}

export async function create(input: Record<string, unknown>, tenantId: number) {
  const data = pickFields(input, FILLABLE)
  coerceTypes(data)
  await exigirModeloDeRastreadorVisivel(data.device_model_id as bigint | undefined, tenantId)

  const novo = {
    tenant_id: BigInt(tenantId),
    status: 'estoque',
    ...data,
    imei: data.imei as string,
    comodato: ('comodato' in data ? (data.comodato as number) : 0),
    // Nasce sem chip: quem marca e o vinculo (`chips.vinculo.ts`) ou o bloco
    // abaixo, nunca o formulario. Ver o comentario de FILLABLE.
    com_chip: 0,
    created_at: new Date(),
    updated_at: new Date(),
  } as Prisma.devicesUncheckedCreateInput

  // O CHIP QUE VEIO DENTRO DA CAIXA. Ver `chips/chip-do-rastreador.ts`: o
  // aparelho quase sempre chega com chip (408 dos 579 em producao), e eram
  // dois cadastros e um "vincular" para registrar uma caixa so.
  if (!temChip(input.chip)) return prisma.devices.create({ data: novo })

  const chip = chipDoRastreadorSchema.parse(input.chip)
  // ICCID e linha repetidos sao recusados ANTES da transacao: descobrir isso
  // depois deixaria o rastreador gravado e o operador com um 409 na tela —
  // ele corrige e salva de novo, e nasce o segundo cadastro do mesmo aparelho.
  await recusarChipJaExistente(tenantId, chip)

  return prisma.$transaction(async (tx) => {
    const device = await tx.devices.create({ data: novo })
    await gravarChipDoRastreador(tx, chip, tenantId, device.id)
    return device
  })
}

export async function update(id: number, tenantId: number, input: Record<string, unknown>) {
  await findOrFail(id, tenantId)
  const data = pickFields(input, UPDATABLE)
  coerceTypes(data)
  await exigirModeloDeRastreadorVisivel(data.device_model_id as bigint | undefined, tenantId)
  return prisma.devices.update({
    where: { id: BigInt(id) },
    data: { ...data, updated_at: new Date() } as Prisma.devicesUncheckedUpdateInput,
  })
}

export async function softDelete(id: number, tenantId: number) {
  await findOrFail(id, tenantId)
  await prisma.devices.update({
    where: { id: BigInt(id) },
    data: { status: 'cancelado', updated_at: new Date() },
  })
}

export interface AssignInput {
  vehicle_id: number
  chip_id?: number | null
  data_instalacao: string
}

export async function assign(deviceId: number, tenantId: number, input: AssignInput) {
  await findOrFail(deviceId, tenantId)

  // Valida vehicle existe no tenant
  const vehicle = await prisma.vehicles.findFirst({
    where: { id: BigInt(input.vehicle_id), tenant_id: BigInt(tenantId) },
  })
  if (!vehicle) throw errors.unprocessable('Veículo não encontrado.')

  // O veiculo ja era conferido; o chip nao era. Sem isto, o vinculo
  // apontava para o chip de outra empresa e a listagem devolvia o ICCID.
  await exigirChipDoTenant(input.chip_id, tenantId)

  return prisma.$transaction(async (tx) => {
    // Desativa assignment ativo anterior deste device
    await tx.device_assignments.updateMany({
      where: { device_id: BigInt(deviceId), tenant_id: BigInt(tenantId), status: 'ativo' },
      data: { status: 'removido', data_remocao: new Date(), updated_at: new Date() },
    })

    const assignment = await tx.device_assignments.create({
      data: {
        tenant_id: BigInt(tenantId),
        device_id: BigInt(deviceId),
        vehicle_id: BigInt(input.vehicle_id),
        chip_id: input.chip_id ? BigInt(input.chip_id) : null,
        data_instalacao: new Date(input.data_instalacao),
        status: 'ativo',
        created_at: new Date(),
        updated_at: new Date(),
      },
    })

    await tx.devices.update({
      where: { id: BigInt(deviceId) },
      data: { status: 'instalado', updated_at: new Date() },
    })

    return assignment
  })
}
