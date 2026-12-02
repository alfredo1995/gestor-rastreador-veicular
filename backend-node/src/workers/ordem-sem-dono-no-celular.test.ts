import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import { prisma } from '../config/database.js'
import { _paraTeste } from './vigia.js'

/**
 * A verificacao que acusa a ordem entregue a quem nao consegue abri-la.
 *
 * ─── O estado que ela existe para pegar ───────────────────────────────
 *
 * A pessoa existe duas vezes: o CADASTRO (`installers`, quem recebe a ordem) e
 * a CONTA (`users`, o login do celular). O que liga as duas e
 * `installers.user_id`, e o campo saiu das telas em 26/09/2026 — o vinculo
 * passou a nascer quando a CONTA e criada, em Usuarios.
 *
 * Sobrou o caminho inverso, e sem aviso nenhum: cadastro criado direto em
 * Cadastros > Instaladores nunca ganha login. Atribuir uma ordem a ele produz
 * trabalho que pessoa alguma enxerga — a lista do tecnico esconde (o escopo
 * esta CERTO: a ordem nao e dele) e `POST /service-orders/:id/transmissao`
 * responde 404. Duas metades corretas, e a instalacao parada.
 *
 * ─── O preco, medido ──────────────────────────────────────────────────
 *
 * Achado em 29/09/2026 rodando o roteiro operacional contra o painel: a ordem
 * foi para o instalador 18 e o tecnico logado nunca a viu. Na mesma medicao,
 * producao tinha 8 cadastros sem login — e a empresa que de fato opera, com
 * 413 veiculos, com os TRES assim. Nenhuma ordem atribuida ainda; no dia em
 * que fosse, o tecnico abriria o celular vazio e ninguem saberia por que.
 *
 * ─── Por que pelo lado da ORDEM, e nao do cadastro ────────────────────
 *
 * Cadastro sem login e legitimo: ha quem registre o tecnico so para agenda e
 * relatorio. Contar cadastros acusaria empresa certa todo dia, para sempre,
 * sem acao possivel — e o alarme que repete sem poder zerar e o que ensina a
 * ignorar os outros ([[alarme-repetido-desliga-o-verdadeiro]]). O defeito
 * nasce no instante em que uma ORDEM ABERTA e entregue a ele.
 */

const CHECK = 'ordem_de_servico_sem_dono_no_celular'

let tenantId: bigint
let comLogin: bigint
let semLogin: bigint
let clientId: bigint

function verificacao() {
  const v = _paraTeste.VERIFICACOES.find((x) => x.nome === CHECK)
  if (!v) throw new Error(`verificacao "${CHECK}" nao existe`)
  return v
}

const agora = () => new Date()

async function ordem(installerId: bigint, status: string) {
  return prisma.service_orders.create({
    data: {
      tenant_id: tenantId, client_id: clientId, installer_id: installerId,
      tipo_servico: 'instalacao', status, created_at: agora(), updated_at: agora(),
    },
    select: { id: true },
  })
}

beforeAll(async () => {
  const sufixo = String(Date.now()).slice(-8)
  const t = await prisma.tenants.create({
    data: {
      empresa_nome: `ORDEM SEM DONO ${sufixo}`,
      cnpj: `81.${sufixo.slice(0, 3)}.${sufixo.slice(3, 6)}/0001-81`,
      email: `ordem.${sufixo}@sem-dono.local`,
      status: 'ativo', plano: 'basico', created_at: agora(), updated_at: agora(),
    },
    select: { id: true },
  })
  tenantId = t.id

  const u = await prisma.users.create({
    data: {
      tenant_id: tenantId, nome: 'TECNICO COM LOGIN', email: `tec.${sufixo}@sem-dono.local`,
      senha: 'x', perfil: 'instalador', status: 'ativo', created_at: agora(), updated_at: agora(),
    },
    select: { id: true },
  })

  const a = await prisma.installers.create({
    data: { tenant_id: tenantId, nome: 'TECNICO COM LOGIN', user_id: u.id, status: 'ativo', created_at: agora(), updated_at: agora() },
    select: { id: true },
  })
  comLogin = a.id

  const b = await prisma.installers.create({
    data: { tenant_id: tenantId, nome: 'TECNICO SEM LOGIN', user_id: null, status: 'ativo', created_at: agora(), updated_at: agora() },
    select: { id: true },
  })
  semLogin = b.id

  const c = await prisma.clients.create({
    data: { tenant_id: tenantId, nome: 'CLIENTE DA ORDEM', status: 'ativo', created_at: agora(), updated_at: agora() },
    select: { id: true },
  })
  clientId = c.id
}, 60_000)

beforeEach(async () => {
  await prisma.service_orders.deleteMany({ where: { tenant_id: tenantId } })
})

afterAll(async () => {
  await prisma.service_orders.deleteMany({ where: { tenant_id: tenantId } })
  await prisma.clients.deleteMany({ where: { tenant_id: tenantId } })
  await prisma.installers.deleteMany({ where: { tenant_id: tenantId } })
  await prisma.users.deleteMany({ where: { tenant_id: tenantId } })
  await prisma.tenants.deleteMany({ where: { id: tenantId } })
})

describe(CHECK, () => {
  it('a verificacao existe e e AVISO, nao critico', () => {
    // Critico acorda gente de madrugada. Isto e trabalho parado no horario
    // comercial, e quem resolve e a empresa criando o acesso.
    expect(verificacao().gravidade).toBe('aviso')
  })

  it('acusa a ordem ABERTA entregue a quem nao tem login', async () => {
    await ordem(semLogin, 'aberta')
    expect(await verificacao().contar()).toBe(1)
  })

  it('nao acusa quando o instalador TEM login', async () => {
    await ordem(comLogin, 'aberta')
    // Guarda contra o oposto do defeito: uma verificacao que contasse toda
    // ordem atribuida ficaria vermelha na empresa saudavel, e seria desligada.
    expect(await verificacao().contar()).toBe(0)
  })

  it('nao acusa ordem ja CONCLUIDA nem CANCELADA', async () => {
    await ordem(semLogin, 'concluida')
    await ordem(semLogin, 'cancelada')
    // Alguem fechou pelo painel: nao ha trabalho parado, e cobrar acesso de
    // celular agora seria acusar o passado — alarme que nao zera nunca.
    expect(await verificacao().contar()).toBe(0)
  })

  it('nao acusa ordem SEM instalador atribuido', async () => {
    await prisma.service_orders.create({
      data: {
        tenant_id: tenantId, client_id: clientId, installer_id: null,
        tipo_servico: 'instalacao', status: 'aberta', created_at: agora(), updated_at: agora(),
      },
    })
    // Ordem ainda sem dono e o fluxo normal de quem abre agora e distribui
    // depois. O defeito e ter dono que nao alcanca.
    expect(await verificacao().contar()).toBe(0)
  })

  it('o texto do alarme diz o que fazer, e nao so o que ha', async () => {
    const texto = verificacao().detalhe(3)
    expect(texto).toContain('3')
    expect(texto.toLowerCase()).toContain('sem login')
    // Sem o caminho do conserto, quem le o alarme sabe que algo esta errado e
    // nao sabe por onde comecar — e o alarme vira ruido.
    expect(texto).toMatch(/Instaladores|Usuarios/)
  })
})
