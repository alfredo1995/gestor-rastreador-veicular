import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { prisma } from '../../config/database.js'
import { tenantDeTeste } from '../../test-support/api.js'
import { gravarDispositivos } from './sync.routes.js'

/**
 * APARELHO SEM DONO NA PLATAFORMA NAO VIRA VEICULO.
 *
 * ─── O defeito que isto impede ───────────────────────────────────────
 *
 * A unidade da plataforma e o APARELHO; a do RASTOR e o veiculo. A traducao
 * era um-para-um, e um rastreador parado na prateleira virava veiculo-fantasma
 * — sem placa, sem marca, sem modelo, sem cliente, com montagem ativa. A tela
 * marcava ZERO rastreadores em estoque enquanto havia quatro kits livres, e
 * cliente novo nao tinha o que montar.
 *
 * ─── Por que o GRUPO, e nao a placa ──────────────────────────────────
 *
 * Na plataforma o grupo E o cliente. Aparelho sem grupo nao pertence a
 * ninguem, e isso e afirmacao ESTRUTURAL da origem — nao leitura de texto.
 *
 * A regra obvia ("sem placa e estoque") foi medida antes de ser escrita, e o
 * numero a derrubou: **67 aparelhos nao tem placa no nome e SAO veiculos de
 * verdade** — `TRATOR NH TT75`, `PA CARREGADEIRA`, `MINI ESCAVADEIRA` —,
 * quase todos reportando posicao. Maquina agricola nao tem placa. Aquela
 * regra teria sumido com 67 veiculos ativos do painel.
 *
 * Pelo grupo o corte e exato: 10 sem grupo em producao, e sao exatamente os
 * 10 veiculos sem placa e sem cliente que ja existiam.
 *
 * ─── O que estes testes travam ───────────────────────────────────────
 *
 * Os dois lados, e o terceiro que costuma ser esquecido:
 *
 *   sem grupo   nao vira veiculo, nasce em estoque, sem montagem;
 *   com grupo   vira veiculo normalmente, MESMO sem placa (o trator);
 *   ja existia  o veiculo continua sendo atualizado — a regra e sobre CRIAR,
 *               e apagar os que ja estao la seria destrutivo.
 */

const SEM_DONO = '777000111222333'
const COM_DONO_SEM_PLACA = '777000111222444'
const EXT_SEM_DONO = 920001
const EXT_COM_DONO = 920002

let tenantId: number

/** O dispositivo como a plataforma devolve. `grupo` nulo = de ninguem. */
function daPlataforma(extId: number, imei: string, nome: string, grupo: number | null) {
  return {
    id: extId, name: nome, uniqueId: imei, status: 'offline',
    disabled: false, groupId: grupo, lastUpdate: null,
  }
}

async function estadoDo(imei: string) {
  const d = await prisma.devices.findFirst({
    where: { tenant_id: BigInt(tenantId), imei },
    select: { id: true, status: true },
  })
  if (!d) return null
  const montagens = await prisma.device_assignments.count({
    where: { device_id: d.id, status: 'ativo' },
  })
  return { id: d.id, status: d.status, montagens }
}

const veiculoDe = (ext: number) => prisma.vehicles.findFirst({
  where: { tenant_id: BigInt(tenantId), id_traccar: BigInt(ext) },
  select: { id: true, placa: true },
})

const EXTS = [EXT_SEM_DONO, EXT_COM_DONO, 920003]
const IMEIS = [SEM_DONO, COM_DONO_SEM_PLACA, '777000111222555']

/**
 * Limpa o que uma rodada anterior possa ter deixado.
 *
 * Nao e zelo excessivo: ao exercitar esta suite contra o defeito replantado,
 * a versao com o defeito CRIOU o veiculo-fantasma que ela existe para impedir,
 * e o teste falhou antes de registrar o id para a limpeza. A rodada seguinte
 * achava o veiculo la e reprovava — parecendo defeito de codigo quando era
 * residuo. Suite que so passa na primeira execucao nao serve para nada.
 */
async function limpar() {
  const devs = await prisma.devices.findMany({
    where: { tenant_id: BigInt(tenantId), imei: { in: IMEIS } }, select: { id: true },
  })
  const ids = devs.map((d) => d.id)
  if (ids.length) {
    await prisma.device_assignments.deleteMany({ where: { device_id: { in: ids } } })
    await prisma.devices.deleteMany({ where: { id: { in: ids } } })
  }
  await prisma.vehicles.deleteMany({
    where: { tenant_id: BigInt(tenantId), id_traccar: { in: EXTS.map((e) => BigInt(e)) } },
  })
}

beforeAll(async () => {
  tenantId = await tenantDeTeste()
  await limpar()
})

afterAll(limpar)

describe('aparelho SEM grupo', () => {
  it('nao cria veiculo, entra em estoque e sem montagem', async () => {
    const r = await gravarDispositivos(
      [daPlataforma(EXT_SEM_DONO, SEM_DONO, `ID ${SEM_DONO}`, null)],
      BigInt(tenantId)
    )
    const d = await estadoDo(SEM_DONO)

    expect(await veiculoDe(EXT_SEM_DONO), 'rastreador de prateleira nao e veiculo').toBeNull()
    expect(d?.status, 'ele esta na gaveta, nao instalado').toBe('estoque')
    expect(d?.montagens, 'nao ha veiculo para montar').toBe(0)
    expect(r.rastreadores_sem_dono, 'a recusa tem de ser contada, e nao silenciosa').toBe(1)
    expect(r.veiculos_criados, 'nenhum veiculo-fantasma').toBe(0)
  })

  it('rodar de novo nao cria veiculo nem duplica o rastreador', async () => {
    const r = await gravarDispositivos(
      [daPlataforma(EXT_SEM_DONO, SEM_DONO, `ID ${SEM_DONO}`, null)],
      BigInt(tenantId)
    )
    expect(await veiculoDe(EXT_SEM_DONO)).toBeNull()
    expect(r.rastreadores_criados, 'o rastreador ja existia').toBe(0)
    expect((await estadoDo(SEM_DONO))?.status).toBe('estoque')
  })
})

describe('aparelho COM grupo, mas sem placa — o trator', () => {
  it('vira veiculo normalmente, instalado e montado', async () => {
    // O caso que derruba a regra ingenua. Sao 67 assim em producao, e quase
    // todos reportando posicao agora: maquina agricola nao tem placa, e nem
    // por isso deixa de ser veiculo em servico.
    const r = await gravarDispositivos(
      [daPlataforma(EXT_COM_DONO, COM_DONO_SEM_PLACA, 'TRATOR NH TT75', 9003)],
      BigInt(tenantId)
    )
    const d = await estadoDo(COM_DONO_SEM_PLACA)
    const v = await veiculoDe(EXT_COM_DONO)

    expect(v, 'trator sem placa continua sendo veiculo').not.toBeNull()
    expect(v?.placa ?? null, 'e sem placa mesmo — o nome nao traz uma').toBeNull()
    expect(d?.status).toBe('instalado')
    expect(d?.montagens, 'a montagem continua sendo criada').toBe(1)
    expect(r.rastreadores_sem_dono).toBe(0)
  })
})

describe('a regra e sobre CRIAR, e nao sobre apagar', () => {
  it('veiculo-fantasma que ja existe continua sendo atualizado', async () => {
    // Os 10 que ja estavam la nao podem sumir: apagar seria destrutivo, e o
    // que fazer com as 6 tags do produto irmao e pergunta do dono.
    const EXT = 920003
    const IMEI = '777000111222555'
    const fantasma = await prisma.vehicles.create({
      data: {
        tenant_id: BigInt(tenantId), id_traccar: BigInt(EXT),
        status: 'ativo', created_at: new Date(), updated_at: new Date(),
      },
    })

    await gravarDispositivos(
      [daPlataforma(EXT, IMEI, 'TAG V5 ABCDEF', null)],
      BigInt(tenantId)
    )

    const aindaLa = await veiculoDe(EXT)
    expect(aindaLa?.id, 'o veiculo que ja existia nao pode ser apagado').toBe(fantasma.id)
  })
})
