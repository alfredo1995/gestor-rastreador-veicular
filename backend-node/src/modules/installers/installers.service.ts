import type { Prisma } from '@prisma/client'
import { prisma } from '../../config/database.js'
import { errors } from '../../core/response.js'
import { statusCounts } from '../../core/status-counts.js'
import { exigirUsuarioDoTenant } from '../../core/vinculos.js'
import { contem } from '../../core/busca.js'
import { temLogin, prepararLogin, gravarLogin } from '../users/login-do-cadastro.js'

const FILLABLE = ['nome', 'telefone', 'cidade', 'valor_instalacao', 'codigo', 'user_id'] as const
const UPDATABLE = [...FILLABLE, 'status'] as const

function pick<K extends string>(input: Record<string, unknown>, fields: readonly K[]): Record<K, unknown> {
  const out = {} as Record<K, unknown>
  for (const f of fields) if (f in input) out[f] = input[f]
  return out
}

export interface ListParams {
  tenantId: number
  page: number
  per_page: number
  search?: string
  status?: string
}

export async function list(p: ListParams) {
  const where: Prisma.installersWhereInput = { tenant_id: BigInt(p.tenantId) }
  if (p.search) {
    where.OR = [
      { nome: contem(p.search) },
      { telefone: contem(p.search) },
      { cidade: contem(p.search) },
    ]
  }
  if (p.status) where.status = p.status

  const [total, items, counts] = await Promise.all([
    prisma.installers.count({ where }),
    prisma.installers.findMany({
      where, orderBy: { nome: 'asc' },
      skip: (p.page - 1) * p.per_page, take: p.per_page,
    }),
    statusCounts(prisma, 'installers', p.tenantId, ['ativo', 'inativo']),
  ])
  return { items: items.map(comAcesso), total, counts }
}

/**
 * Este tecnico consegue abrir a ordem no celular?
 *
 * O cadastro de instalador e o LOGIN sao duas coisas, ligadas por `user_id`.
 * Sem esse vinculo, a ordem atribuida a ele nao aparece para pessoa nenhuma:
 * a lista do tecnico esconde (o escopo esta certo) e a conferencia de
 * transmissao responde 404. Nada da erro, e a instalacao simplesmente nao
 * acontece.
 *
 * Medido em 29/09/2026, rodando o roteiro operacional: 8 cadastros assim em
 * producao, e a empresa que de fato opera com os TRES sem acesso.
 *
 * Sai como TEXTO, e nao como o `user_id` cru, porque quem le a lista precisa
 * da resposta e nao do numero — e porque a tela e um `CrudPage`, que imprime a
 * coluna como ela vem. O campo "Usuario do app" saiu das telas em 26/09/2026
 * de proposito (o vinculo nasce ao criar a conta em Usuarios, veja
 * `users/cadastro-de-campo.ts`); isto aqui nao o traz de volta — so mostra o
 * ESTADO, para quem esta sem acesso aparecer antes de receber uma ordem.
 */
function comAcesso<T extends { user_id: bigint | null }>(i: T): T & { acesso_app: string } {
  return { ...i, acesso_app: i.user_id ? 'Com login' : 'Sem login' }
}

export async function findOrFail(id: number, tenantId: number) {
  const i = await prisma.installers.findFirst({ where: { id: BigInt(id), tenant_id: BigInt(tenantId) } })
  if (!i) throw errors.notFound('Instalador não encontrado.')
  return i
}

export async function show(id: number, tenantId: number) {
  const installer = await findOrFail(id, tenantId)
  let user = null
  if (installer.user_id) {
    // findFirst com tenant, e nao findUnique: o vinculo pode ter sido gravado
    // antes da validacao existir, e a tela nao deve exibir usuario de outra
    // empresa por causa de dado antigo.
    user = await prisma.users.findFirst({
      where: { id: installer.user_id, tenant_id: BigInt(tenantId) },
      select: { id: true, nome: true, email: true },
    })
  }
  /*
   * AS ORDENS DESTE TECNICO — o unico numero que diz se o cadastro vale algo.
   *
   * Entrou em 07/10/2026 com a ficha do instalador, e e a pergunta que a tela
   * nao sabia responder: a lista mostra nome, cidade e valor, e nenhum deles
   * muda quando o tecnico para de trabalhar. Um cadastro com zero ordens em
   * aberto e zero concluidas e um cadastro que nunca foi usado; um com ordens
   * EM ABERTO e `acesso_app: 'Sem login'` e trabalho parado agora — e esse par
   * so aparece quando os dois numeros estao na mesma tela.
   *
   * Pela COLUNA `installer_id`, e nao pelo nome: e a mesma armadilha que o
   * ponto de instalacao levou ate 06/10/2026, quando a conta era
   * `endereco LIKE '%' || nome || '%'` e um ponto chamado "CENTRO" colhia toda
   * ordem cujo endereco tivesse a palavra.
   *
   * Os estados sao os mesmos do ponto de proposito: `pendentes` conta
   * `aberta`, `agendada` e `em_andamento` — as tres que ainda esperam alguem.
   * `cancelada` nao entra em nenhuma das duas colunas, e e por isso que a soma
   * das duas pode ser menor que o total.
   */
  const stats = await prisma.$queryRaw<Array<{ total_os: bigint; concluidas: bigint; pendentes: bigint }>>`
    SELECT COUNT(*) AS total_os,
           SUM(CASE WHEN status = 'concluida' THEN 1 ELSE 0 END) AS concluidas,
           SUM(CASE WHEN status IN ('aberta','agendada','em_andamento') THEN 1 ELSE 0 END) AS pendentes
    FROM service_orders
    WHERE tenant_id = ${BigInt(tenantId)} AND installer_id = ${BigInt(id)}
  `
  return {
    // `comAcesso`, a MESMA funcao da listagem: a ficha abre a partir do cartao
    // e precisa da mesma resposta. Repetir `user_id ? ... : ...` aqui seria a
    // segunda leitura da regra, e e assim que a lista passa a dizer uma coisa e
    // o quadro, outra.
    ...comAcesso(installer),
    user,
    os_stats: stats[0]
      ? {
          total_os: Number(stats[0].total_os),
          concluidas: Number(stats[0].concluidas ?? 0),
          pendentes: Number(stats[0].pendentes ?? 0),
        }
      : { total_os: 0, concluidas: 0, pendentes: 0 },
  }
}

/**
 * UM LOGIN, UM CADASTRO.
 *
 * ─── O defeito que isto fecha, medido em 07/10/2026 ───────────────────
 *
 * Semeando a agenda da empresa de teste, um mesmo login ficou sendo o acesso
 * de DOIS cadastros de instalador: o antigo ("TECNICO T ESTE 2", com 33 ordens)
 * e um recem-criado ("Tecnico Teste 2", com zero). Nao houve erro em lugar
 * nenhum — as duas gravacoes eram validas, cada uma por si.
 *
 * O prejuizo aparece depois, e e grande: `escopoDoTecnico` resolve "qual
 * cadastro e meu?" com um `findFirst` SEM ordenacao. Com dois, o banco escolhe,
 * e as ordens do outro cadastro passam a responder 404 para o proprio tecnico —
 * ele abre o celular e as 33 visitas dele nao existem. Foi exatamente o que
 * aconteceu: a conversa da ordem recusou o recado do tecnico na ordem DELE.
 *
 * Mesma familia do `ordem_sem_dono_no_celular` do vigia: as duas metades
 * certas, e o trabalho parado. Ali falta vinculo; aqui ha vinculo demais.
 *
 * Por que 422 e nao "desliga o outro": qual dos dois cadastros fica com o
 * historico (ordens concluidas, fechamento, comissao do ponto) e decisao de
 * quem manda na empresa — nao conserto automatico. A mensagem diz QUAL cadastro
 * esta no caminho, com o id, para a escolha ser possivel.
 */
async function exigirLoginDeUmCadastroSo(
  userId: unknown,
  tenantId: number,
  exceto?: number
): Promise<void> {
  if (userId == null) return
  const id = Number(userId)
  if (!Number.isInteger(id) || id <= 0) return
  const outro = await prisma.installers.findFirst({
    where: {
      tenant_id: BigInt(tenantId),
      user_id: BigInt(id),
      ...(exceto ? { id: { not: BigInt(exceto) } } : {}),
    },
    orderBy: { id: 'asc' },
    select: { id: true, nome: true },
  })
  if (!outro) return
  throw errors.unprocessable(
    `Este login já é o acesso do instalador "${outro.nome}" (cadastro #${Number(outro.id)}). ` +
    'Um login pertence a um cadastro só: com dois, o técnico deixa de ver no celular as ordens ' +
    'de um deles. Desvincule o outro cadastro antes, ou dê um login próprio a este.'
  )
}

export async function create(input: Record<string, unknown>, tenantId: number) {
  const data = pick(input, FILLABLE)
  // O `user_id` vem do corpo: sem esta checagem, apontar para um usuario de
  // outra empresa fazia a listagem devolver o nome e o e-mail dele pelo JOIN.
  await exigirUsuarioDoTenant(data.user_id as number | undefined, tenantId)
  await exigirLoginDeUmCadastroSo(data.user_id, tenantId)
  if (data.user_id && typeof data.user_id === 'number') data.user_id = BigInt(data.user_id)

  const nome = data.nome as string
  // O ACESSO AO CELULAR NASCE COM O TECNICO, quando o formulario ja trouxe
  // e-mail e senha. Medido em 09/10/2026: 9 dos 21 instaladores de producao
  // nao tem login, e sem ele `/agenda/me` devolve `installer: null` — o
  // tecnico abre o aplicativo e nao ha visita nenhuma. A conta nasce no mesmo
  // commit do cadastro; ver `users/login-do-cadastro.ts`.
  //
  // O login e novo, entao `exigirLoginDeUmCadastroSo` nao tem o que achar: nao
  // existe outro cadastro apontando para uma conta que acabou de ser criada.
  if (!temLogin(input.login)) {
    return prisma.installers.create({
      data: {
        tenant_id: BigInt(tenantId), status: 'ativo',
        ...data, nome,
        created_at: new Date(), updated_at: new Date(),
      } as Prisma.installersUncheckedCreateInput,
    })
  }

  const preparado = await prepararLogin(input.login, tenantId, { nome })
  return prisma.$transaction(async (tx) => {
    const userId = await gravarLogin(tx, preparado, {
      tenantId, perfil: 'instalador', nome, telefone: data.telefone,
    })
    return tx.installers.create({
      data: {
        tenant_id: BigInt(tenantId), status: 'ativo',
        ...data, nome, user_id: userId,
        created_at: new Date(), updated_at: new Date(),
      } as Prisma.installersUncheckedCreateInput,
    })
  })
}

export async function update(id: number, tenantId: number, input: Record<string, unknown>) {
  const atual = await findOrFail(id, tenantId)
  const data = pick(input, UPDATABLE)
  await exigirUsuarioDoTenant(data.user_id as number | undefined, tenantId)
  // `exceto: id` porque regravar o MESMO vinculo no proprio cadastro nao e
  // conflito — sem isso, salvar o instalador sem mexer no login daria 422.
  await exigirLoginDeUmCadastroSo(data.user_id, tenantId, id)
  if (data.user_id && typeof data.user_id === 'number') data.user_id = BigInt(data.user_id)

  // DAR ACESSO A QUEM JA ESTAVA CADASTRADO — o caso dos nove instaladores sem
  // login medidos em producao. So quando ainda NAO ha conta: com uma ja
  // ligada, criar outra daria dois logins para o mesmo tecnico, e o inverso
  // disso (um login em dois cadastros) ja custou as ordens sumirem do celular
  // dele — ver `um-login-um-cadastro.test.ts`.
  if (temLogin(input.login) && atual.user_id == null) {
    const nome = (data.nome as string) ?? atual.nome
    const preparado = await prepararLogin(input.login, tenantId, { nome })
    return prisma.$transaction(async (tx) => {
      const userId = await gravarLogin(tx, preparado, {
        tenantId, perfil: 'instalador', nome, telefone: data.telefone ?? atual.telefone,
      })
      return tx.installers.update({
        where: { id: BigInt(id) },
        data: { ...data, user_id: userId, updated_at: new Date() } as Prisma.installersUncheckedUpdateInput,
      })
    })
  }

  return prisma.installers.update({
    where: { id: BigInt(id) },
    data: { ...data, updated_at: new Date() } as Prisma.installersUncheckedUpdateInput,
  })
}

export async function softDelete(id: number, tenantId: number) {
  await findOrFail(id, tenantId)
  await prisma.installers.update({
    where: { id: BigInt(id) },
    data: { status: 'inativo', updated_at: new Date() },
  })
}
