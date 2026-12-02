import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest'
import { prisma } from '../../config/database.js'
import { usoDoPlano } from './empresa.plano.js'

/**
 * O AVISO DE ESTOURO DE PLANO.
 *
 * Metade do valor deste arquivo esta em `quando NAO avisar`: um alarme que
 * dispara sem ter o que fazer ensina a ignorar todos os outros, e o primeiro
 * a ser ignorado sera justamente o que importa.
 *
 * Os cenarios sao montados trocando o PLANO de uma empresa so deste arquivo e
 * criando placas de verdade — e nao chamando a funcao com numeros inventados.
 * O que se quer provar e a contagem, e contagem remendada nao prova contagem.
 */

let tenant: bigint
const limpar = { veiculos: [] as bigint[], planos: [] as bigint[] }

/** Cria um plano de faixa e aponta a empresa de teste para ele. */
async function comPlano(opcoes: { min: number; max: number; sobConsulta?: boolean }) {
  const agora = new Date()
  const p = await prisma.platform_plans.create({
    data: {
      plataforma: 'trackmax',
      nome: `FAIXA TESTE ${opcoes.min}-${opcoes.max}`,
      min_veiculos: opcoes.min,
      max_veiculos: opcoes.max,
      valor: 100,
      sob_consulta: opcoes.sobConsulta ? 1 : 0,
      status: 'ativo',
      created_at: agora,
      updated_at: agora,
    },
    select: { id: true },
  })
  limpar.planos.push(p.id)
  await prisma.tenants.update({ where: { id: tenant }, data: { platform_plan_id: p.id } })
  return p.id
}

/** Cria N placas nao canceladas. */
async function comPlacas(quantidade: number, status = 'ativo') {
  const agora = new Date()
  for (let i = 0; i < quantidade; i++) {
    const v = await prisma.vehicles.create({
      data: {
        tenant_id: tenant,
        placa: `PL${String(Date.now()).slice(-5)}${String(i).padStart(2, '0')}`,
        status,
        created_at: agora,
        updated_at: agora,
      },
      select: { id: true },
    })
    limpar.veiculos.push(v.id)
  }
}

beforeAll(async () => {
  // ─── Empresa PROPRIA, e nao a empresa de teste compartilhada ──────────
  //
  // Os casos afirmam numeros absolutos (`usados === 3`), entao so fecham se a
  // empresa comecar sem placa nenhuma. A primeira versao conseguia isso
  // apagando as placas da empresa de teste — e o estrago nao ficava neste
  // arquivo: `checklist-antes-e-depois.test.ts` e `service-orders.campo.test.ts`
  // procuram uma placa da semente, e passaram a morrer com "semente sem
  // veiculo" em TODA execucao seguinte, ate alguem rodar `db:semear:demo` de
  // novo. Uma empresa so deste arquivo custa uma linha e nao alcanca ninguem.
  const sufixo = String(Date.now()).slice(-8)
  const agora = new Date()
  const t = await prisma.tenants.create({
    data: {
      empresa_nome: `PLANO_TESTE ${sufixo}`,
      cnpj: `98.${sufixo.slice(0, 3)}.${sufixo.slice(3, 6)}/0001-98`,
      email: `plano.${sufixo}@plano-teste.local`,
      status: 'ativo',
      plano: 'basico',
      created_at: agora,
      updated_at: agora,
    },
    select: { id: true },
  })
  tenant = t.id
}, 60_000)

afterEach(async () => {
  // Tira a lista da mao ANTES de esperar o banco. Zerar depois do `await`
  // apagaria tambem o que outro teste tivesse empilhado enquanto a exclusao
  // corria — e a placa ficaria para tras, estourando a contagem do teste
  // seguinte, que mede exatamente a diferenca que ele mesmo cria.
  const ids = limpar.veiculos.splice(0)
  await prisma.vehicles.deleteMany({ where: { id: { in: ids } } })
})

afterAll(async () => {
  // A empresa e deste arquivo: sai inteira, nao se "devolve" a um estado
  // anterior que nunca existiu. A ORDEM importa — enquanto o tenant existir,
  // `platform_plan_id` ainda aponta para os planos de teste e apagar os planos
  // primeiro esbarra na chave estrangeira.
  await prisma.vehicles.deleteMany({ where: { tenant_id: tenant } })
  await prisma.tenants.delete({ where: { id: tenant } })
  await prisma.platform_plans.deleteMany({ where: { id: { in: limpar.planos } } })
})

describe('dentro da faixa contratada', () => {
  it('nao avisa, e diz quanto ainda cabe', async () => {
    await comPlano({ min: 50, max: 101 })
    await comPlacas(3)

    const r = await usoDoPlano(Number(tenant))
    expect(r.usados).toBe(3)
    expect(r.max_veiculos).toBe(101)
    expect(r.min_veiculos).toBe(50)
    expect(r.estourou).toBe(false)
    expect(r.excedentes).toBe(0)
    expect(r.restantes).toBe(98)
  })

  it('EXATAMENTE no teto ainda nao estourou', async () => {
    // A faixa e "50 a 101": 101 placas e a ultima que CABE. Errar o sinal aqui
    // faria o aviso disparar em todo cliente que preencheu o plano direitinho
    // — e um alarme que acusa quem esta certo e desligado na primeira semana.
    await comPlano({ min: 1, max: 3 })
    await comPlacas(3)

    const r = await usoDoPlano(Number(tenant))
    expect(r.usados).toBe(3)
    expect(r.estourou).toBe(false)
    expect(r.restantes).toBe(0)
  })
})

describe('passou da faixa', () => {
  it('avisa e diz QUANTAS passaram', async () => {
    await comPlano({ min: 1, max: 3 })
    await comPlacas(5)

    const r = await usoDoPlano(Number(tenant))
    expect(r.usados).toBe(5)
    expect(r.estourou).toBe(true)
    expect(r.excedentes).toBe(2)
    // Nunca negativo: "restam -2" nao quer dizer nada na tela.
    expect(r.restantes).toBe(0)
  })

  it('placa CANCELADA nao ocupa vaga', async () => {
    // Mesmo criterio do `veiculos_total` do Dashboard. Contar cancelada faria
    // o aviso acusar estouro por placa que a empresa ja devolveu — e o numero
    // do aviso brigaria com o do painel, na mesma tela.
    await comPlano({ min: 1, max: 3 })
    await comPlacas(3)
    await comPlacas(4, 'cancelado')

    const r = await usoDoPlano(Number(tenant))
    expect(r.usados).toBe(3)
    expect(r.estourou).toBe(false)
  })
})

describe('quando NAO avisar', () => {
  it('empresa sem plano nenhum nao estoura teto nenhum', async () => {
    // Pedir "aumente seu plano" a quem nao tem plano e um alarme sem acao
    // possivel. E ha empresa assim em producao: plano e coluna anulavel.
    await prisma.tenants.update({ where: { id: tenant }, data: { platform_plan_id: null } })
    await comPlacas(9)

    const r = await usoDoPlano(Number(tenant))
    expect(r.usados).toBe(9)
    expect(r.max_veiculos).toBeNull()
    expect(r.estourou).toBe(false)
    expect(r.restantes).toBeNull()
  })

  it('faixa SOB CONSULTA tem rotulo, nao teto', async () => {
    // "Acima de 10.000 placas" nao tem preco de tabela: o `max_veiculos` dela
    // e um rotulo. Tratar como limite acusaria estouro justamente em quem ja
    // esta no maior contrato que existe.
    await comPlano({ min: 10000, max: 10000, sobConsulta: true })
    await comPlacas(4)

    const r = await usoDoPlano(Number(tenant))
    expect(r.sob_consulta).toBe(true)
    expect(r.estourou).toBe(false)
    expect(r.restantes).toBeNull()
    // O numero continua vindo, para a tela poder exibir a faixa contratada.
    expect(r.max_veiculos).toBe(10000)
  })
})
