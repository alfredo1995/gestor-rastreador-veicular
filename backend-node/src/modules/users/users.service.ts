import bcrypt from 'bcrypt'
import { motivoDeSenhaFraca } from '../../core/senha.js'
import { agoraParaRevogacao } from '../../middleware/auth.js'
import { prisma } from '../../config/database.js'
import { errors } from '../../core/response.js'
import { statusCounts } from '../../core/status-counts.js'
import type { Prisma } from '@prisma/client'
import { contem, igual } from '../../core/busca.js'
import { garantirCadastroDeCampo } from './cadastro-de-campo.js'

/**
 * Os perfis que uma conta de EMPRESA pode ter (super_admin nao entra: ele nao
 * pertence a empresa nenhuma).
 *
 * Exportada porque o `z.enum` do controlador nascia desta mesma lista escrita
 * a mao, e duas copias da mesma lista so ficam iguais ate alguem acrescentar
 * um perfil em uma delas — a partir dai a validacao aceitaria o que o tipo
 * proibe, ou o contrario.
 */
export const PERFIL_USER = ['admin', 'financeiro', 'supervisor', 'vendedor', 'instalador', 'suporte'] as const
type PerfilUser = (typeof PERFIL_USER)[number]

export interface ListParams {
  tenantId: number
  page: number
  per_page: number
  search?: string
  perfil?: string
  status?: string
}

export async function list(p: ListParams) {
  const where: Prisma.usersWhereInput = { tenant_id: BigInt(p.tenantId) }
  if (p.search) {
    where.OR = [
      { nome: contem(p.search) },
      { email: contem(p.search) },
    ]
  }
  if (p.perfil) where.perfil = p.perfil as Prisma.usersWhereInput['perfil']
  if (p.status) where.status = p.status as 'ativo' | 'inativo'

  const [total, items, counts] = await Promise.all([
    prisma.users.count({ where }),
    prisma.users.findMany({
      where,
      orderBy: { nome: 'asc' },
      skip: (p.page - 1) * p.per_page,
      take: p.per_page,
      select: {
        id: true, tenant_id: true, nome: true, email: true, telefone: true,
        perfil: true, comissao: true, status: true, last_login: true,
        created_at: true, updated_at: true,
      },
    }),
    statusCounts(prisma, 'users', p.tenantId, ['ativo', 'inativo']),
  ])
  return { items, total, counts }
}

export async function findOrFail(id: number, tenantId: number) {
  const user = await prisma.users.findFirst({
    where: { id: BigInt(id), tenant_id: BigInt(tenantId) },
    select: {
      id: true, tenant_id: true, nome: true, email: true, telefone: true,
      perfil: true, comissao: true, status: true, last_login: true,
      created_at: true, updated_at: true,
    },
  })
  if (!user) throw errors.notFound('Usuário não encontrado.')
  return user
}

export interface CreateInput {
  tenantId: number
  nome: string
  email: string
  senha: string
  telefone?: string | null
  perfil: PerfilUser
  comissao?: number | null
}

export async function create(input: CreateInput) {
  const existing = await prisma.users.findFirst({
    where: { email: igual(input.email), tenant_id: BigInt(input.tenantId) },
  })
  if (existing) {
    throw errors.unprocessable('Este e-mail já esta cadastrado.', { email: ['E-mail já em uso.'] })
  }

  recusarSenhaQueEntregaAConta(input, { email: input.email, nome: input.nome })

  const senhaHash = await bcrypt.hash(input.senha, 12)
  const criada = await prisma.users.create({
    data: {
      tenant_id: BigInt(input.tenantId),
      nome: input.nome,
      email: input.email,
      senha: senhaHash,
      telefone: input.telefone ?? null,
      perfil: input.perfil,
      comissao: input.comissao ?? 0,
      status: 'ativo',
      created_at: new Date(),
      updated_at: new Date(),
    },
    select: {
      id: true, tenant_id: true, nome: true, email: true, telefone: true,
      perfil: true, comissao: true, status: true, created_at: true,
    },
  })
  // Instalador e vendedor precisam do cadastro de campo ligado a conta, ou
  // abrem o celular vazio. Ver `cadastro-de-campo.ts`.
  await garantirCadastroDeCampo(criada)
  return criada
}

export interface UpdateInput {
  nome?: string
  email?: string
  senha?: string
  telefone?: string | null
  perfil?: PerfilUser
  comissao?: number | null
  status?: 'ativo' | 'inativo'
}

export async function update(id: number, tenantId: number, input: UpdateInput) {
  const atual = await findOrFail(id, tenantId)

  // A conta pode estar so trocando a senha, sem mandar nome nem e-mail. Sem
  // cair no que ESTA gravado, a conferencia contra o proprio dado da conta
  // ficaria cega exatamente na operacao mais comum: "esqueci minha senha".
  recusarSenhaQueEntregaAConta(input, atual)

  if (input.email) {
    const dupe = await prisma.users.findFirst({
      where: { email: igual(input.email), tenant_id: BigInt(tenantId), NOT: { id: BigInt(id) } },
    })
    if (dupe) throw errors.unprocessable('Este e-mail já esta cadastrado.')
  }

  const data: Prisma.usersUpdateInput = { updated_at: new Date() }
  if (input.nome !== undefined) data.nome = input.nome
  if (input.email !== undefined) data.email = input.email
  if (input.telefone !== undefined) data.telefone = input.telefone
  if (input.perfil !== undefined) data.perfil = input.perfil
  if (input.comissao !== undefined && input.comissao !== null) data.comissao = input.comissao
  if (input.status !== undefined) data.status = input.status
  if (input.senha) {
    data.senha = await bcrypt.hash(input.senha, 12)
    // Senha nova derruba as sessoes antigas. Sem isto, trocar a senha depois de
    // um vazamento nao tirava ninguem de dentro: o token seguia valido, e
    // renovavel por `/auth/refresh` indefinidamente (17/09/2026).
    data.sessoes_validas_apos = agoraParaRevogacao()
    // Definir senha e o que libera a conta importada: sem isto, `login`
    // continuaria recusando para sempre (ver auth.service.ts).
    data.must_change_password = 0
  }

  const salva = await prisma.users.update({
    where: { id: BigInt(id) },
    data,
    select: {
      id: true, tenant_id: true, nome: true, email: true, telefone: true,
      perfil: true, comissao: true, status: true,
    },
  })
  // Roda em toda edicao, e nao so na troca de perfil: e assim que a conta
  // criada ANTES desta regra ganha o vinculo — basta salvar ela uma vez.
  await garantirCadastroDeCampo(salva)
  return salva
}

export async function softDelete(id: number, tenantId: number, currentUserId: number) {
  if (id === currentUserId) {
    throw errors.forbidden('Você não pode desativar sua própria conta.')
  }
  await findOrFail(id, tenantId)
  await prisma.users.update({
    where: { id: BigInt(id) },
    data: { status: 'inativo', updated_at: new Date() },
  })
}

/**
 * Recusa senha que contenha o proprio nome ou e-mail da conta.
 *
 * Mora aqui, e nao no schema Zod, porque no Zod um campo nao enxerga os
 * irmaos dele: `senha` nao tem como saber qual `email` veio no mesmo corpo.
 * O resto da politica (comprimento, teto de bytes, lista de recusa) vive em
 * `core/senha.ts` e ja rodou na validacao da rota.
 */
function recusarSenhaQueEntregaAConta(
  input: { senha?: string; email?: string; nome?: string },
  atual: { email: string; nome: string },
) {
  const senha = input.senha
  // Os `??` moram AQUI, e nao no corpo de `update`: cada um deles conta como
  // um ramo para o teto de complexidade, e o teto e uma catraca que se
  // respeita dividindo, e nao subindo o numero.
  const contexto = { email: input.email ?? atual.email, nome: input.nome ?? atual.nome }
  // Senha ausente e uma edicao que nao mexe em senha, e nao uma senha vazia.
  // O "se veio" mora aqui para `update` nao ganhar mais um ramo — o teto de
  // complexidade do projeto e uma catraca, e o jeito de respeita-la e dividir,
  // nao subir o numero.
  if (senha === undefined) return
  const motivo = motivoDeSenhaFraca(senha, contexto)
  if (motivo) throw errors.unprocessable(motivo, { senha: [motivo] })
}
