import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import { prisma } from '../config/database.js'
import { _paraTeste, contarBloqueioTravadoPelaMetade } from './vigia.js'

/**
 * A verificacao que denuncia o bloqueio travado pela metade.
 *
 * ─── O estado que ela existe para acusar ──────────────────────────────
 *
 * Suspender um inadimplente exige DUAS chaves ligadas:
 *
 *   dunning_steps.ativo = 1           no passo de acao `bloquear`
 *   TRACKING_SOMENTE_LEITURA = false  no ambiente
 *
 * Ligar so a primeira e o caso perigoso, e ele NAO da erro em lugar nenhum: a
 * regua roda, o passo executa, `dunning_executions` grava uma linha e a tela
 * mostra uma execucao. Na plataforma nao acontece nada — `dunning.bloqueio`
 * conta `travado` e devolve `plataforma_somente_leitura`, que de proposito nao
 * conta como falha (a recusa e deliberada, e soma-la a `fail` mandaria
 * procurar defeito numa integracao boa).
 *
 * Resultado: **a empresa acredita que suspendeu quem nao paga, e a pessoa
 * segue com o rastreamento inteiro.**
 *
 * ─── Por que so um sentido ────────────────────────────────────────────
 *
 * Escrita liberada com o passo desligado NAO e acusado: sem o passo, nenhum
 * bloqueio e tentado e nao ha ilusao de que algo aconteceu. A verificacao e
 * para o estado que MENTE, e nao para todo estado incompleto.
 *
 * ─── A trava chega por PARAMETRO, e isso e o ponto ────────────────────
 *
 * A primeira versao destes testes lia `env.TRACKING_SOMENTE_LEITURA`. Como o
 * padrao da variavel e `false`, a suite roda com a trava DESLIGADA — e o caso
 * principal saia por um `return` logo no comeco. Cinco testes verdes, e o unico
 * que importava nunca executou.
 *
 * E a mesma cegueira que ja apareceu aqui tres vezes por outros caminhos (o
 * byte 0x08, o filtro por prefixo de rota, o item de menu). Por isso
 * `contarBloqueioTravadoPelaMetade` recebe a trava: os dois lados sao
 * exercitados de verdade, independentemente do `.env` da maquina.
 */

const CHECK = 'bloqueio_travado_pela_metade'

let tenantId: bigint
let regraId: bigint
let passoId: bigint

function verificacao() {
  const v = _paraTeste.VERIFICACOES.find((x) => x.nome === CHECK)
  if (!v) throw new Error(`verificacao "${CHECK}" nao existe`)
  return v
}

/** Liga ou desliga a regra e o passo desta empresa de teste. */
async function estado(regraAtiva: boolean, passoAtivo: boolean): Promise<void> {
  await prisma.dunning_rules.update({
    where: { id: regraId }, data: { ativo: regraAtiva ? 1 : 0 },
  })
  await prisma.dunning_steps.update({
    where: { id: passoId }, data: { ativo: passoAtivo ? 1 : 0 },
  })
}

beforeAll(async () => {
  const agora = new Date()
  const t = await prisma.tenants.create({
    data: {
      empresa_nome: `MEIA CHAVE ${String(Date.now()).slice(-8)}`,
      cnpj: `95.${String(Date.now()).slice(-6, -3)}.${String(Date.now()).slice(-3)}/0001-95`,
      email: `meia.chave.${Date.now()}@vigia-teste.local`,
      status: 'ativo', plano: 'basico', created_at: agora, updated_at: agora,
    },
    select: { id: true },
  })
  tenantId = t.id

  const r = await prisma.dunning_rules.create({
    data: {
      tenant_id: tenantId, nome: 'Regua de teste da meia chave', ativo: 0,
      created_at: agora, updated_at: agora,
    },
    select: { id: true },
  })
  regraId = r.id

  const s = await prisma.dunning_steps.create({
    data: {
      tenant_id: tenantId, dunning_rule_id: regraId, ordem: 1, dias_offset: 25,
      canal: 'sistema', acao: 'bloquear', ativo: 0,
      created_at: agora, updated_at: agora,
    },
    select: { id: true },
  })
  passoId = s.id
})

beforeEach(async () => {
  await estado(false, false)
})

afterAll(async () => {
  await prisma.dunning_steps.deleteMany({ where: { tenant_id: tenantId } })
  await prisma.dunning_rules.deleteMany({ where: { tenant_id: tenantId } })
  await prisma.tenants.delete({ where: { id: tenantId } })
})

describe('a verificacao existe e esta ligada ao vigia', () => {
  it('faz parte das verificacoes, e e critica', () => {
    const v = verificacao()
    expect(v.gravidade, 'a empresa acha que suspendeu e nao suspendeu').toBe('critico')
  })

  it('a mensagem diz as DUAS saidas, e nao so o problema', () => {
    const texto = verificacao().detalhe(1)
    expect(texto).toContain('TRACKING_SOMENTE_LEITURA')
    expect(texto, 'nao diz como desligar o passo').toMatch(/Regua|regua/)
    expect(texto, 'nao diz que as duas andam juntas').toContain('as duas chaves andam juntas')
  })
})

describe('o que ela conta', () => {
  /** O ESTADO PERIGOSO: passo ligado com a escrita travada. */
  it('acusa passo de bloqueio ATIVO com a escrita travada', async () => {
    const antes = await contarGlobal()
    await estado(true, true)
    expect(
      await contarBloqueioTravadoPelaMetade(true),
      'a meia-chave passou despercebida'
    ).toBe(antes + 1)
  })

  /** O MESMO estado, com a escrita liberada: nao ha o que acusar. */
  it('com a escrita liberada, o mesmo passo nao e acusado', async () => {
    await estado(true, true)
    expect(await contarBloqueioTravadoPelaMetade(false)).toBe(0)
  })

  it('nao acusa quando o passo esta desligado', async () => {
    const antes = await contarGlobal()
    await estado(true, false)
    expect(await contarBloqueioTravadoPelaMetade(true)).toBe(antes)
  })

  /**
   * Passo ligado numa regua DESLIGADA nao dispara nada: o worker nem chega ao
   * passo. Acusar aqui seria alarme sobre um estado que nao produz efeito — e
   * alarme que nao corresponde a risco e o que ensina a ignorar os outros.
   */
  it('nao acusa passo ativo em regua desligada', async () => {
    const antes = await contarGlobal()
    await estado(false, true)
    expect(await contarBloqueioTravadoPelaMetade(true)).toBe(antes)
  })
})

/** Quantos casos existem no banco fora do que este arquivo montou. */
async function contarGlobal(): Promise<number> {
  const linhas = await prisma.$queryRaw<Array<{ n: bigint }>>`
    SELECT COUNT(*) AS n
    FROM dunning_steps s
    JOIN dunning_rules r ON r.id = s.dunning_rule_id AND r.tenant_id = s.tenant_id
    WHERE s.acao = 'bloquear' AND s.ativo = 1 AND r.ativo = 1
      AND s.tenant_id <> ${tenantId}
  `
  return Number(linhas[0]?.n ?? 0)
}
