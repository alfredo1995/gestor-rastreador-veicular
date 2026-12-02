import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import { prisma } from '../config/database.js'
import { _paraTeste, contarAtosEmVolumeAnomalo } from './vigia.js'
import { atosQueAlcancamOCliente } from '../observabilidade/atos.js'

/**
 * A verificacao que acusa o sistema falando com o cliente muito acima do normal.
 *
 * ─── O que ela existe para pegar ──────────────────────────────────────
 *
 * Entre 30/08 e 01/09/2026 sairam 32 cobrancas reais e 24 e-mails sobre um
 * preco que um script de simulacao tinha inventado. Ninguem percebeu por TRES
 * DIAS, e quem percebeu foi a propria empresa cobrada.
 *
 * Nenhuma das quatorze verificacoes existentes podia pegar isso, e o motivo e
 * estrutural: elas medem estado QUEBRADO, e ali nada estava quebrado. A emissao
 * funcionou, o gateway aceitou, o e-mail saiu. Era **ato certo sobre dado
 * errado**, e a unica pista era o VOLUME.
 *
 * ─── A lista de atos chega por PARAMETRO ──────────────────────────────
 *
 * Mesmo motivo da trava em `bloqueio_travado_pela_metade`: com a lista lida
 * dentro da funcao, o teste nao teria como exercitar o corte entre o que
 * alcanca o cliente e o que nao alcanca — e passaria verde sem provar a parte
 * que importa.
 */

const CHECK = 'atos_em_volume_anomalo'
const ALCANCAM = atosQueAlcancamOCliente()

let tenantId: bigint

function verificacao() {
  const v = _paraTeste.VERIFICACOES.find((x) => x.nome === CHECK)
  if (!v) throw new Error(`verificacao "${CHECK}" nao existe`)
  return v
}

/** Data naive em UTC, como todas as colunas deste banco. */
function diasAtras(n: number): Date {
  const agora = new Date()
  const utc = new Date(
    Date.UTC(agora.getUTCFullYear(), agora.getUTCMonth(), agora.getUTCDate(), 12, 0, 0)
  )
  utc.setUTCDate(utc.getUTCDate() - n)
  return utc
}

async function semear(quantos: number, diaAtras: number, ato: string, ok = true): Promise<void> {
  if (quantos <= 0) return
  await prisma.atos_do_sistema.createMany({
    data: Array.from({ length: quantos }, () => ({
      tenant_id: tenantId,
      ato,
      ordenante: 'worker:suite',
      ok,
      criado_em: diasAtras(diaAtras),
    })),
  })
}

/** Quantas empresas OUTRAS ja estao acusadas — o teste afirma sobre o delta. */
async function contarGlobal(): Promise<number> {
  const antes = await contarAtosEmVolumeAnomalo(ALCANCAM)
  return antes
}

beforeAll(async () => {
  const agora = new Date()
  const marca = String(Date.now()).slice(-8)
  const t = await prisma.tenants.create({
    data: {
      empresa_nome: `VOLUME ANOMALO ${marca}`,
      cnpj: `93.${marca.slice(0, 3)}.${marca.slice(3, 6)}/0001-93`,
      email: `volume.${Date.now()}@vigia-teste.local`,
      status: 'ativo', plano: 'basico',
      created_at: agora, updated_at: agora,
    },
    select: { id: true },
  })
  tenantId = t.id
})

beforeEach(async () => {
  await prisma.atos_do_sistema.deleteMany({ where: { tenant_id: tenantId } })
})

afterAll(async () => {
  await prisma.atos_do_sistema.deleteMany({ where: { tenant_id: tenantId } })
  await prisma.tenants.delete({ where: { id: tenantId } })
})

describe('a verificacao existe e esta ligada ao vigia', () => {
  it('faz parte das verificacoes, e e aviso', () => {
    expect(verificacao().gravidade).toBe('aviso')
  })

  /**
   * A mensagem tem de dizer ONDE olhar e o que a resposta significa. Um alarme
   * sobre volume, sem o campo que separa "uma pessoa pediu" de "a maquina
   * decidiu", manda o operador procurar sem saber o que procura.
   */
  it('a mensagem aponta o ordenante e a tabela', () => {
    const texto = verificacao().detalhe(1)
    expect(texto, 'nao diz onde esta a resposta').toContain('ordenante')
    expect(texto, 'nao nomeia o registro').toMatch(/atos_do_sistema|Observabilidade/)
    expect(texto, 'nao diz que pode ser trabalho legitimo').toMatch(/ignore|voce que mandou/i)
  })
})

describe('o que ela conta', () => {
  /** A FORMA DO INCIDENTE: nada por dias, e de repente dezenas. */
  it('acusa o pico depois de dias em zero', async () => {
    const antes = await contarGlobal()
    await semear(24, 0, 'mensagem_ao_cliente')
    expect(
      await contarAtosEmVolumeAnomalo(ALCANCAM),
      'o pico de 24 depois de zero passou despercebido — e essa e a forma do incidente'
    ).toBe(antes + 1)
  })

  /**
   * O piso existe para o alarme nao tocar com numero pequeno: sem ele, 1 ato
   * depois de uma semana de zero seria "infinitas vezes acima", e ele tocaria
   * toda vez que o sistema fizesse a primeira coisa depois de um feriado.
   */
  it('nao acusa volume pequeno, mesmo sem historico nenhum', async () => {
    const antes = await contarGlobal()
    await semear(9, 0, 'mensagem_ao_cliente')
    expect(await contarAtosEmVolumeAnomalo(ALCANCAM)).toBe(antes)
  })

  /**
   * Rotina nao e anomalia. Uma empresa que fala com 30 clientes todo dia nao
   * pode ser acusada por falar com 30 hoje — senao o alarme vira ruido e leva
   * os outros quatorze junto.
   */
  it('nao acusa quem sempre falou nesse volume', async () => {
    const antes = await contarGlobal()
    await semear(30, 1, 'mensagem_ao_cliente')
    await semear(30, 2, 'mensagem_ao_cliente')
    await semear(32, 0, 'mensagem_ao_cliente')
    expect(await contarAtosEmVolumeAnomalo(ALCANCAM)).toBe(antes)
  })

  /**
   * Criar fatura e reversivel com um UPDATE; mandar e-mail nao se desfaz.
   * Contar os dois juntos faria o alarme tocar por trabalho interno.
   */
  it('nao conta ato que NAO alcanca o cliente', async () => {
    const antes = await contarGlobal()
    await semear(200, 0, 'fatura_criada')
    expect(
      await contarAtosEmVolumeAnomalo(ALCANCAM),
      'duzentas faturas criadas nao sao duzentas mensagens enviadas'
    ).toBe(antes)
  })

  /**
   * Tentativa que falhou nao alcancou ninguem. Conta-la faria o alarme tocar
   * justamente quando o sistema NAO conseguiu fazer nada.
   */
  it('nao conta ato que falhou', async () => {
    const antes = await contarGlobal()
    await semear(50, 0, 'mensagem_ao_cliente', false)
    expect(await contarAtosEmVolumeAnomalo(ALCANCAM)).toBe(antes)
  })

  /** Lista vazia nao acusa nada: sem eixo, nao ha o que comparar. */
  it('com a lista de atos vazia, nao acusa ninguem', async () => {
    await semear(500, 0, 'mensagem_ao_cliente')
    expect(await contarAtosEmVolumeAnomalo([])).toBe(0)
  })
})
