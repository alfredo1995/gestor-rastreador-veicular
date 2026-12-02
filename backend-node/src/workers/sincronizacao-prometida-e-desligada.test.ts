import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import { prisma } from '../config/database.js'
import { _paraTeste, contarSincronizacaoPrometidaEDesligada } from './vigia.js'

/**
 * A verificacao que denuncia a sincronizacao prometida no cadastro e desligada
 * no servidor.
 *
 * ─── O estado que ela existe para acusar ──────────────────────────────
 *
 * "Esta empresa sincroniza" e uma intencao que mora em DOIS lugares:
 *
 *   tenants.modo_operacao = 'api'   no banco, visivel na tela de Integracoes
 *   WORKER_SYNC_POSICOES = true     no `.env`, invisivel para quem usa o painel
 *
 * Ligar so o primeiro e o caso que MENTE: a tela diz `api`, o mapa mostra a
 * ultima posicao conhecida com cara de atual, e `ultima_sync` envelhece para
 * sempre. `sincronizacao_atrasada` dispara — corretamente, e apontando para o
 * lugar errado.
 *
 * ─── O preco que ja foi pago ──────────────────────────────────────────
 *
 * De 30/08 a 02/09/2026 a producao ficou com alarme critico vermelho por tres
 * dias, certo pelo motivo errado: os tres workers de sync estavam `false` no
 * `.env` e a empresa 2 continuava em modo `api`. Quem lesse o alarme iria
 * conferir a credencial da TrackMax. A causa estava num arquivo do servidor.
 *
 * O desfecho foi pior: tirar a empresa do modo `api` calou TRES alarmes de uma
 * vez e o vigia ficou verde sem nada ter sido consertado.
 *
 * ─── A trava chega por PARAMETRO, e isso e o ponto ────────────────────
 *
 * Mesma razao da irma `bloqueio_travado_pela_metade`: lida de `env` aqui
 * dentro, a suite rodaria sempre com o padrao da variavel e o caso principal
 * sairia por um `return` no comeco — verde sem exercitar nada, que e a guarda
 * cega que este projeto ja pegou quatro vezes.
 */

const CHECK = 'sincronizacao_prometida_e_desligada'

let tenantId: bigint

function verificacao() {
  const v = _paraTeste.VERIFICACOES.find((x) => x.nome === CHECK)
  if (!v) throw new Error(`verificacao "${CHECK}" nao existe`)
  return v
}

/** Poe a empresa de teste no modo e na situacao pedidos. */
async function estado(modo: string, situacao: string): Promise<void> {
  await prisma.tenants.update({
    where: { id: tenantId },
    data: { modo_operacao: modo, status: situacao },
  })
}

beforeAll(async () => {
  const agora = new Date()
  const marca = String(Date.now()).slice(-8)
  const t = await prisma.tenants.create({
    data: {
      empresa_nome: `PROMESSA DE SYNC ${marca}`,
      cnpj: `94.${marca.slice(0, 3)}.${marca.slice(3, 6)}/0001-94`,
      email: `promessa.sync.${Date.now()}@vigia-teste.local`,
      status: 'ativo', plano: 'basico', modo_operacao: 'manual',
      created_at: agora, updated_at: agora,
    },
    select: { id: true },
  })
  tenantId = t.id
})

beforeEach(async () => {
  await estado('manual', 'ativo')
})

afterAll(async () => {
  await prisma.tenants.delete({ where: { id: tenantId } })
})

describe('a verificacao existe e esta ligada ao vigia', () => {
  /**
   * `aviso`, e nao critico, DE PROPOSITO: neste estado
   * `sincronizacao_atrasada` (critico) ja esta disparando e carrega a
   * urgencia. Um segundo critico sobre a mesma situacao contaria o problema
   * duas vezes e faria o placar mentir para cima. O que esta acrescenta e o
   * diagnostico, nao a urgencia.
   */
  it('faz parte das verificacoes, e e aviso', () => {
    expect(verificacao().gravidade).toBe('aviso')
  })

  it('a mensagem diz as DUAS saidas, e nao so o problema', () => {
    const texto = verificacao().detalhe(1)
    expect(texto, 'nao nomeia a chave do .env').toContain('WORKER_SYNC_POSICOES')
    expect(texto, 'nao nomeia a chave do banco').toContain('modo_operacao')
    expect(texto, 'nao diz que as duas andam juntas').toMatch(/as duas chaves andam juntas/i)
  })

  /**
   * Ela tem de se distinguir da irma critica: as duas descrevem a mesma
   * situacao e mandam olhar lugares OPOSTOS. Mensagem que nao diz onde
   * procurar devolve os tres dias de diagnostico errado.
   */
  it('a mensagem manda olhar o servidor, e nao a plataforma', () => {
    expect(verificacao().detalhe(1)).toMatch(/\.env/)
  })
})

describe('o que ela conta', () => {
  /** O ESTADO QUE MENTE: cadastro promete `api`, ninguem pede posicao. */
  it('acusa empresa em modo api com o worker de posicoes desligado', async () => {
    const antes = await contarGlobal()
    await estado('api', 'ativo')
    expect(
      await contarSincronizacaoPrometidaEDesligada(false),
      'a promessa quebrada passou despercebida'
    ).toBe(antes + 1)
  })

  /** A MESMA empresa, com o worker ligado: a promessa esta sendo cumprida. */
  it('com o worker de posicoes ligado, a mesma empresa nao e acusada', async () => {
    await estado('api', 'ativo')
    expect(await contarSincronizacaoPrometidaEDesligada(true)).toBe(0)
  })

  /**
   * Empresa manual com o worker desligado e o estado COERENTE — e e o estado
   * em que a producao ficou em 02/09. Acusar aqui seria alarme sobre uma
   * decisao inteira, que e o jeito mais rapido de a verificacao ser ignorada.
   */
  it('nao acusa empresa em modo manual', async () => {
    const antes = await contarGlobal()
    await estado('manual', 'ativo')
    expect(await contarSincronizacaoPrometidaEDesligada(false)).toBe(antes)
  })

  /**
   * Empresa INATIVA em modo `api` nao e acusada: ninguem esta olhando o mapa
   * dela, e os proprios workers de sync so selecionam `status = 'ativo'`.
   * Contar aqui e nao contar la faria o alarme apontar para uma empresa que o
   * sistema ja ignora.
   */
  it('nao acusa empresa inativa, mesmo em modo api', async () => {
    const antes = await contarGlobal()
    await estado('api', 'inativo')
    expect(await contarSincronizacaoPrometidaEDesligada(false)).toBe(antes)
  })
})

/** Quantos casos existem no banco fora do que este arquivo montou. */
async function contarGlobal(): Promise<number> {
  const linhas = await prisma.$queryRaw<Array<{ n: bigint }>>`
    SELECT COUNT(*) AS n
    FROM tenants
    WHERE modo_operacao = 'api' AND status = 'ativo'
      AND id <> ${tenantId}
  `
  return Number(linhas[0]?.n ?? 0)
}
