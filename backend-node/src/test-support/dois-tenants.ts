/**
 * Fixture de dois tenants para testes de isolamento.
 *
 * Cria uma segunda empresa completa — com usuario admin proprio e um registro
 * de cada recurso relevante — para que se possa tentar, de fato, acessar os
 * dados dela usando o token da primeira. Sem isso nao ha como testar
 * vazamento entre clientes: com um tenant so, qualquer consulta "passa".
 *
 * Tudo criado aqui carrega a marca abaixo e e removido ao final. Os dados de
 * demonstracao do tenant 1 nao sao tocados.
 */
import bcrypt from 'bcrypt'
import { prisma } from '../config/database.js'

export const MARCA = 'ISOLAMENTO_TESTE'
export const SENHA_INTRUSO = 'Intruso@2025'

export interface TenantVizinho {
  tenantId: bigint
  email: string
  senha: string
  /** Um id de cada recurso, pertencente a este tenant. */
  recursos: Record<string, bigint>
}

/** Cria a segunda empresa com um registro de cada recurso. */
export async function criarTenantVizinho(): Promise<TenantVizinho> {
  const sufixo = String(Date.now()).slice(-8)
  const email = `intruso.${sufixo}@isolamento-teste.local`

  const tenant = await prisma.tenants.create({
    data: {
      empresa_nome: `${MARCA} ${sufixo}`,
      cnpj: `99.${sufixo.slice(0, 3)}.${sufixo.slice(3, 6)}/0001-99`,
      email,
      status: 'ativo',
      plano: 'basico',
      created_at: new Date(),
      updated_at: new Date(),
    },
  })
  const tenantId = tenant.id
  const agora = new Date()

  const usuario = await prisma.users.create({
    data: {
      tenant_id: tenantId, nome: `Admin ${MARCA}`, email,
      senha: await bcrypt.hash(SENHA_INTRUSO, 12),
      perfil: 'admin', status: 'ativo', created_at: agora, updated_at: agora,
    },
  })

  const cliente = await prisma.clients.create({
    data: {
      tenant_id: tenantId, nome: `Cliente do ${MARCA}`, cpf_cnpj: `999.${sufixo.slice(0, 3)}.${sufixo.slice(3, 6)}-99`,
      email: `cliente.${sufixo}@isolamento-teste.local`,
      status: 'ativo', tipo_cadastro: 'completo', valor_mensal: 99.9,
      created_at: agora, updated_at: agora,
    },
  })

  const veiculo = await prisma.vehicles.create({
    data: {
      tenant_id: tenantId, client_id: cliente.id, placa: `ZZZ${sufixo.slice(0, 4)}`,
      marca: 'SIGILO', modelo: 'CONFIDENCIAL', status: 'ativo',
      created_at: agora, updated_at: agora,
    },
  })

  const rastreador = await prisma.devices.create({
    data: {
      tenant_id: tenantId, imei: `88${sufixo}${sufixo.slice(0, 3)}`,
      identificador: `${MARCA}-DEV`, status: 'estoque', created_at: agora, updated_at: agora,
    },
  })

  const chip = await prisma.chips.create({
    data: {
      tenant_id: tenantId, iccid: `8955${sufixo}${sufixo}`, operadora: 'SIGILO',
      status: 'disponivel', created_at: agora, updated_at: agora,
    },
  })

  const fatura = await prisma.invoices.create({
    data: {
      tenant_id: tenantId, client_id: cliente.id, valor: 999.99,
      status: 'pendente', vencimento: agora, created_at: agora, updated_at: agora,
    },
  })

  const ordem = await prisma.service_orders.create({
    data: {
      // numero_os e varchar(20) — nao cabe a marca completa
      tenant_id: tenantId, numero_os: `OS-ISO-${sufixo}`, tipo_servico: 'instalacao',
      client_id: cliente.id, status: 'aberta', created_at: agora, updated_at: agora,
    },
  })

  const vendedor = await prisma.sellers.create({
    data: {
      tenant_id: tenantId, nome: `Vendedor ${MARCA}`, comissao: 5,
      status: 'ativo', created_at: agora, updated_at: agora,
    },
  })

  const instalador = await prisma.installers.create({
    data: {
      tenant_id: tenantId, nome: `Instalador ${MARCA}`,
      status: 'ativo', created_at: agora, updated_at: agora,
    },
  })

  const despesa = await prisma.expenses.create({
    data: {
      tenant_id: tenantId, descricao: `Despesa ${MARCA}`, valor: 777.77,
      categoria: 'outros', data: agora, status: 'pendente',
      created_at: agora, updated_at: agora,
    },
  })

  const plano = await prisma.plans.create({
    data: {
      tenant_id: tenantId, nome: `Plano ${MARCA}`, valor: 88.88,
      status: 'ativo', created_at: agora, updated_at: agora,
    },
  })

  const ticket = await prisma.support_tickets.create({
    data: {
      tenant_id: tenantId, client_id: cliente.id, assunto: `Ticket ${MARCA}`,
      descricao: 'confidencial', status: 'aberto', prioridade: 'media',
      created_at: agora, updated_at: agora,
    },
  })

  return {
    tenantId,
    email,
    senha: SENHA_INTRUSO,
    recursos: {
      clients: cliente.id,
      vehicles: veiculo.id,
      devices: rastreador.id,
      chips: chip.id,
      invoices: fatura.id,
      'service-orders': ordem.id,
      sellers: vendedor.id,
      installers: instalador.id,
      expenses: despesa.id,
      plans: plano.id,
      'support-tickets': ticket.id,
      users: usuario.id,
    },
  }
}

/** Remove tudo que o fixture criou, na ordem que respeita as chaves. */
export async function removerTenantVizinho(t: TenantVizinho): Promise<void> {
  const id = t.tenantId
  await prisma.support_tickets.deleteMany({ where: { tenant_id: id } })
  await prisma.service_orders.deleteMany({ where: { tenant_id: id } })
  await prisma.invoices.deleteMany({ where: { tenant_id: id } })
  await prisma.expenses.deleteMany({ where: { tenant_id: id } })
  await prisma.vehicles.deleteMany({ where: { tenant_id: id } })
  await prisma.clients.deleteMany({ where: { tenant_id: id } })
  await prisma.devices.deleteMany({ where: { tenant_id: id } })
  await prisma.chips.deleteMany({ where: { tenant_id: id } })
  await prisma.sellers.deleteMany({ where: { tenant_id: id } })
  await prisma.installers.deleteMany({ where: { tenant_id: id } })
  await prisma.plans.deleteMany({ where: { tenant_id: id } })
  await prisma.users.deleteMany({ where: { tenant_id: id } })
  await prisma.tenants.delete({ where: { id } }).catch(() => {})
}
