/**
 * Conta de instalador ou vendedor ja nasce ligada ao cadastro de campo.
 *
 * ─── O defeito que isto fecha ─────────────────────────────────────────
 *
 * A pessoa existe duas vezes: a CONTA (`users`, o login) e o CADASTRO
 * (`installers` / `sellers`, quem recebe a OS ou a comissao). O que liga as
 * duas e `user_id` no cadastro — e ate 26/09/2026 esse vinculo era um campo
 * "Usuario do app" que alguem precisava lembrar de escolher nas telas de
 * Instaladores e Vendedores. Esquecido, o tecnico abria o celular com a
 * agenda VAZIA (`/agenda/me` devolve `installer: null`) e o vendedor via
 * "voce nao tem cadastro" em Minhas Comissoes, sem erro nenhum em lugar
 * nenhum. O dono pediu o campo fora das telas; o vinculo passou a ser feito
 * aqui, no unico momento em que se sabe as duas pontas: quando a conta e
 * criada ou muda de perfil.
 *
 * ─── A ordem de procura, e o porque de cada passo ─────────────────────
 *
 *   1. ja existe cadastro com este `user_id`   nada a fazer — rodar de novo
 *                                              (editar a conta) nao duplica;
 *   2. existe cadastro SEM conta com o mesmo   adota — e o tecnico que a
 *      nome                                    empresa cadastrou antes de dar
 *                                              login a ele. Criar outro
 *                                              deixaria as OS antigas num
 *                                              cadastro e o login no outro;
 *   3. nenhum dos dois                         cria, com nome e telefone da
 *                                              conta.
 *
 * Desligar a conta NAO desfaz o vinculo: OS concluida e comissao paga
 * continuam sendo daquela pessoa.
 */

import { prisma } from '../../config/database.js'
import { igual } from '../../core/busca.js'

interface ContaDeCampo {
  id: bigint
  tenant_id: bigint | null
  nome: string
  telefone: string | null
  perfil: string
  comissao?: unknown
}

export async function garantirCadastroDeCampo(conta: ContaDeCampo): Promise<void> {
  if (conta.tenant_id == null) return
  if (conta.perfil === 'instalador') return garantirInstalador(conta, conta.tenant_id)
  if (conta.perfil === 'vendedor') return garantirVendedor(conta, conta.tenant_id)
}

/** Mesmo nome, sem diferenca de maiuscula nem espaco nas pontas. */
function mesmoNome(nome: string) {
  return igual(nome.trim())
}

async function garantirInstalador(conta: ContaDeCampo, tenantId: bigint): Promise<void> {
  const ligado = await prisma.installers.findFirst({ where: { tenant_id: tenantId, user_id: conta.id } })
  if (ligado) return

  const solto = await prisma.installers.findFirst({
    where: { tenant_id: tenantId, user_id: null, nome: mesmoNome(conta.nome) },
    orderBy: { id: 'asc' },
  })
  const agora = new Date()
  if (solto) {
    await prisma.installers.update({ where: { id: solto.id }, data: { user_id: conta.id, updated_at: agora } })
    return
  }
  await prisma.installers.create({
    data: {
      tenant_id: tenantId,
      user_id: conta.id,
      nome: conta.nome,
      telefone: conta.telefone,
      status: 'ativo',
      created_at: agora,
      updated_at: agora,
    },
  })
}

async function garantirVendedor(conta: ContaDeCampo, tenantId: bigint): Promise<void> {
  const ligado = await prisma.sellers.findFirst({ where: { tenant_id: tenantId, user_id: conta.id } })
  if (ligado) return

  const solto = await prisma.sellers.findFirst({
    where: { tenant_id: tenantId, user_id: null, nome: mesmoNome(conta.nome) },
    orderBy: { id: 'asc' },
  })
  const agora = new Date()
  if (solto) {
    await prisma.sellers.update({ where: { id: solto.id }, data: { user_id: conta.id, updated_at: agora } })
    return
  }
  await prisma.sellers.create({
    data: {
      tenant_id: tenantId,
      user_id: conta.id,
      nome: conta.nome,
      telefone: conta.telefone,
      // O percentual da CONTA, que a tela de Usuarios ja pede; sem ele o
      // vendedor nasceria com 0% e a primeira comissao sairia zerada.
      comissao: Number(conta.comissao ?? 0),
      status: 'ativo',
      created_at: agora,
      updated_at: agora,
    },
  })
}
