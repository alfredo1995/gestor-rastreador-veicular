import { prisma } from '../config/database.js'
import { errors } from './response.js'

/**
 * Chave estrangeira que veio do CORPO da requisicao pertence a esta empresa?
 *
 * ─── Por que isto existe ──────────────────────────────────────────────
 * O escopo de tenant deste sistema e manual: nao ha `$extends` nem `$use` no
 * Prisma, entao cada consulta precisa lembrar do `tenant_id`. A revisao de
 * 19/08/2026 mostrou que a lembranca falha sempre no mesmo lugar — o id que
 * chega no corpo, e nao na URL.
 *
 * O padrao do defeito era este: a rota confere que o REGISTRO e do tenant
 * (`findOrFail(id, tenantId)`), grava o `user_id` / `client_id` /
 * `operadora_id` que veio no corpo sem conferir nada, e a listagem depois faz
 * `LEFT JOIN users u ON u.id = t.user_id` e devolve o nome resolvido. Ou seja:
 * gravar o id de um usuario de outra empresa e ler a listagem virava um
 * oraculo de nome e e-mail, enumeravel id por id.
 *
 * Foi assim em `sellers`, `installers`, `support-tickets`, `notifications`,
 * `apns`, `pacotes-mb` e no vinculo de chip em `devices` — sete lugares
 * repetindo a mesma omissao. Por isso a checagem virou funcao: sete copias
 * divergem na primeira mudanca, e a que ficar para tras vira o proximo
 * vazamento.
 *
 * ─── A mensagem ──────────────────────────────────────────────────────
 * Sempre "nao encontrado", igual a de id inexistente. Quem sonda ids nao deve
 * conseguir distinguir "existe, mas e de outra empresa" de "nao existe" — a
 * diferenca ja seria informacao.
 */

async function exigir(
  existe: boolean,
  rotulo: string
): Promise<void> {
  if (!existe) throw errors.notFound(`${rotulo} não encontrado.`)
}

/**
 * Id que chegou do corpo, em qualquer forma, virando `bigint`.
 *
 * ─── Por que a coercao mora AQUI, e nao em cada chamada ───────────────
 *
 * Metade dos schemas do sistema declara o id como `z.coerce.number()` e a
 * outra metade como `z.union([z.number(), z.string()])` — formulario manda
 * texto, e as duas formas convivem. Exigir `number` obrigaria cada ponto de
 * chamada a lembrar de converter, e o ponto que esquecer nao ganha erro de
 * compilacao: ganha uma checagem que nunca roda.
 *
 * Foi o que quase aconteceu em 10/09/2026 — o compilador reclamou em tres
 * lugares, e "resolver" com `Number(x)` em cada um teria funcionado ate o
 * quarto.
 *
 * Texto que nao e numero devolve `null` e a checagem RECUSA: um id ilegivel
 * nao pertence a empresa nenhuma.
 */
type IdDoCorpo = number | bigint | string | null | undefined

function paraId(v: IdDoCorpo): bigint | null {
  if (v === null || v === undefined || v === '') return null
  try {
    const n = typeof v === 'bigint' ? v : BigInt(Math.trunc(Number(v)))
    return n > 0n ? n : null
  } catch { return null }
}

/** Usuario do proprio tenant. `null`/`undefined` passa: o campo e opcional. */
export async function exigirUsuarioDoTenant(
  userId: IdDoCorpo,
  tenantId: number | bigint
): Promise<void> {
  const alvo = paraId(userId)
  if (alvo === null) return
  const achou = await prisma.users.findFirst({
    where: { id: alvo, tenant_id: BigInt(tenantId) },
    select: { id: true },
  })
  await exigir(!!achou, 'Usuario')
}

/** Cliente do proprio tenant. */
export async function exigirClienteDoTenant(
  clientId: IdDoCorpo,
  tenantId: number | bigint
): Promise<void> {
  const alvo = paraId(clientId)
  if (alvo === null) return
  const achou = await prisma.clients.findFirst({
    where: { id: alvo, tenant_id: BigInt(tenantId) },
    select: { id: true },
  })
  await exigir(!!achou, 'Cliente')
}

/**
 * Operadora do proprio tenant.
 *
 * Diferente do catalogo de modelos de rastreador, `operadoras.tenant_id` NAO e
 * opcional: nao existe operadora compartilhada entre empresas. A checagem e
 * igualdade simples.
 */
export async function exigirOperadoraDoTenant(
  operadoraId: IdDoCorpo,
  tenantId: number | bigint
): Promise<void> {
  const alvo = paraId(operadoraId)
  if (alvo === null) return
  const achou = await prisma.operadoras.findFirst({
    where: { id: alvo, tenant_id: BigInt(tenantId) },
    select: { id: true },
  })
  await exigir(!!achou, 'Operadora')
}

/** Chip do proprio tenant. */
export async function exigirChipDoTenant(
  chipId: IdDoCorpo,
  tenantId: number | bigint
): Promise<void> {
  const alvo = paraId(chipId)
  if (alvo === null) return
  const achou = await prisma.chips.findFirst({
    where: { id: alvo, tenant_id: BigInt(tenantId) },
    select: { id: true },
  })
  await exigir(!!achou, 'Chip')
}

/** Veiculo do proprio tenant. */
export async function exigirVeiculoDoTenant(
  vehicleId: IdDoCorpo,
  tenantId: number | bigint
): Promise<void> {
  const alvo = paraId(vehicleId)
  if (alvo === null) return
  const achou = await prisma.vehicles.findFirst({
    where: { id: alvo, tenant_id: BigInt(tenantId) },
    select: { id: true },
  })
  await exigir(!!achou, 'Veiculo')
}

/** Instalador do proprio tenant. */
export async function exigirInstaladorDoTenant(
  installerId: IdDoCorpo,
  tenantId: number | bigint
): Promise<void> {
  const alvo = paraId(installerId)
  if (alvo === null) return
  const achou = await prisma.installers.findFirst({
    where: { id: alvo, tenant_id: BigInt(tenantId) },
    select: { id: true },
  })
  await exigir(!!achou, 'Instalador')
}

/** Vendedor do proprio tenant. */
export async function exigirVendedorDoTenant(
  sellerId: IdDoCorpo,
  tenantId: number | bigint
): Promise<void> {
  const alvo = paraId(sellerId)
  if (alvo === null) return
  const achou = await prisma.sellers.findFirst({
    where: { id: alvo, tenant_id: BigInt(tenantId) },
    select: { id: true },
  })
  await exigir(!!achou, 'Vendedor')
}

/**
 * Cliente do proprio tenant, quando ele e a PESSOA de um fechamento.
 *
 * Mesma consulta de `exigirClienteDoTenant`, com outro rotulo: num fechamento
 * a pessoa e o INDICADOR, e "Cliente nao encontrado" mandaria procurar na tela
 * errada.
 */
async function exigirIndicadorDoTenant(
  clientId: IdDoCorpo,
  tenantId: number | bigint
): Promise<void> {
  const alvo = paraId(clientId)
  const achou = alvo === null ? null : await prisma.clients.findFirst({
    where: { id: alvo, tenant_id: BigInt(tenantId) },
    select: { id: true },
  })
  await exigir(!!achou, 'Indicador')
}

/**
 * A PESSOA de um fechamento — vinculo POLIMORFICO.
 *
 * `payouts.pessoa_id` aponta para quatro tabelas diferentes conforme o `tipo`,
 * e por isso NAO ha chave estrangeira que o proteja: nao existe FK que aponte
 * para "uma de quatro tabelas". A unica defesa possivel e esta, no codigo.
 *
 * Achado em 10/09/2026 pela varredura: `POST /payouts` aceitava o vendedor de
 * outra empresa e devolvia 201. O fechamento e uma ordem de PAGAMENTO — a
 * linha nasce com `pessoa_nome` que o proprio pedido escolhe, entao um id
 * alheio produz um pagamento em nome de alguem que nao e da empresa.
 *
 * O `default` NAO passa: tipo novo entra recusando, e nao aceitando. Um
 * `switch` que ignora o que nao conhece e o mesmo que nao ter switch.
 */
export async function exigirPessoaDoFechamento(
  tipo: string,
  pessoaId: IdDoCorpo,
  tenantId: number | bigint,
  origem?: string | null
): Promise<void> {
  if (paraId(pessoaId) === null) return
  switch (tipo) {
    case 'vendedor': return exigirVendedorDoTenant(pessoaId, tenantId)
    case 'tecnico': return exigirInstaladorDoTenant(pessoaId, tenantId)
    // Indicador tem DUAS origens desde 26/09/2026: o cliente (`referrals`) e o
    // parceiro (`indicadores`). Os ids colidem, entao a origem decide a tabela
    // — conferir o parceiro 3 contra `clients` aprovaria o cliente 3.
    case 'indicador':
      return origem === 'indicadores'
        ? exigirIndicadorParceiroDoTenant(pessoaId, tenantId)
        : exigirIndicadorDoTenant(pessoaId, tenantId)
    case 'ponto': return exigirPontoDeInstalacaoDoTenant(pessoaId, tenantId)
    default: throw errors.notFound('Pessoa não encontrada.')
  }
}

/** Ponto de instalacao do proprio tenant. */
export async function exigirPontoDeInstalacaoDoTenant(
  pontoId: IdDoCorpo,
  tenantId: number | bigint
): Promise<void> {
  const alvo = paraId(pontoId)
  if (alvo === null) return
  const achou = await prisma.installation_points.findFirst({
    where: { id: alvo, tenant_id: BigInt(tenantId) },
    select: { id: true },
  })
  await exigir(!!achou, 'Ponto de instalacao')
}

/*
 * ─── Acrescimos da revisao multi-tenant de 16/09/2026 ─────────────────
 * Cinco FKs do corpo que ainda eram gravadas sem conferir a empresa: nenhuma
 * resolvia nome por JOIN no dia da revisao (por isso nao vazavam), mas cada uma
 * deixava no banco uma referencia cruzada — e o primeiro JOIN escrito sem o
 * filtro vira o oraculo de nome descrito no topo deste arquivo.
 */

/** Fatura do proprio tenant. */
export async function exigirFaturaDoTenant(
  invoiceId: IdDoCorpo,
  tenantId: number | bigint
): Promise<void> {
  const alvo = paraId(invoiceId)
  if (alvo === null) return
  const achou = await prisma.invoices.findFirst({
    where: { id: alvo, tenant_id: BigInt(tenantId) },
    select: { id: true },
  })
  await exigir(!!achou, 'Fatura')
}

/** Rastreador do proprio tenant. */
export async function exigirDispositivoDoTenant(
  deviceId: IdDoCorpo,
  tenantId: number | bigint
): Promise<void> {
  const alvo = paraId(deviceId)
  if (alvo === null) return
  const achou = await prisma.devices.findFirst({
    where: { id: alvo, tenant_id: BigInt(tenantId) },
    select: { id: true },
  })
  await exigir(!!achou, 'Rastreador')
}

/** Regua de cobranca do proprio tenant. */
export async function exigirReguaDoTenant(
  ruleId: IdDoCorpo,
  tenantId: number | bigint
): Promise<void> {
  const alvo = paraId(ruleId)
  if (alvo === null) return
  const achou = await prisma.dunning_rules.findFirst({
    where: { id: alvo, tenant_id: BigInt(tenantId) },
    select: { id: true },
  })
  await exigir(!!achou, 'Regua')
}

/**
 * Modelo de rastreador do proprio tenant OU do catalogo padrao.
 *
 * Diferente das outras: `device_models.tenant_id` NULL e o catalogo
 * compartilhado, que toda empresa pode usar (e ninguem pode editar).
 */
export async function exigirModeloDeRastreadorVisivel(
  modelId: IdDoCorpo,
  tenantId: number | bigint
): Promise<void> {
  const alvo = paraId(modelId)
  if (alvo === null) return
  const achou = await prisma.device_models.findFirst({
    where: { id: alvo, OR: [{ tenant_id: BigInt(tenantId) }, { tenant_id: null }] },
    select: { id: true },
  })
  await exigir(!!achou, 'Modelo de rastreador')
}

/** Fornecedor do proprio tenant. */
export async function exigirFornecedorDoTenant(
  fornecedorId: IdDoCorpo,
  tenantId: number | bigint
): Promise<void> {
  const alvo = paraId(fornecedorId)
  if (alvo === null) return
  const achou = await prisma.fornecedores.findFirst({
    where: { id: alvo, tenant_id: BigInt(tenantId) },
    select: { id: true },
  })
  await exigir(!!achou, 'Fornecedor')
}

/** Modelo de contrato do proprio tenant. */
export async function exigirModeloDeContratoDoTenant(
  templateId: IdDoCorpo,
  tenantId: number | bigint
): Promise<void> {
  const alvo = paraId(templateId)
  if (alvo === null) return
  const achou = await prisma.contract_templates.findFirst({
    where: { id: alvo, tenant_id: BigInt(tenantId) },
    select: { id: true },
  })
  await exigir(!!achou, 'Modelo de contrato')
}

/**
 * O parceiro que indicou o lead. Vem do corpo, como o vendedor: sem conferir
 * o dono, apontar para o indicador de outra empresa faria o fechamento DESTA
 * pagar recompensa a quem ela nunca contratou.
 */
export async function exigirIndicadorParceiroDoTenant(
  indicadorId: IdDoCorpo,
  tenantId: number | bigint
): Promise<void> {
  const alvo = paraId(indicadorId)
  if (alvo === null) return
  const achou = await prisma.indicadores.findFirst({
    where: { id: alvo, tenant_id: BigInt(tenantId) },
    select: { id: true },
  })
  await exigir(!!achou, 'Indicador')
}
