import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import { prisma } from '../config/database.js'
import { _paraTeste } from './vigia.js'

/**
 * O unico CRITICO do vigia sobre a plataforma de rastreamento.
 *
 * ─── O estado que ela existe para acusar ──────────────────────────────
 *
 * Empresa em modo `api`, com veiculo ativo, e NADA chegando da plataforma:
 * nem cadastro sincronizado, nem uma posicao gravada. E a assinatura de
 * credencial morta (senha trocada, usuario removido) ou plataforma fora do ar,
 * e o mapa dessa empresa esta mostrando o passado com cara de presente.
 *
 * ─── O defeito que este arquivo existe para nao deixar voltar ─────────
 *
 * Ate 05/10/2026 a conta era so `tenants.ultima_sync` mais velha que 26h. Quem
 * escreve essa coluna e o `sync-cadastros` — o unico job que SOBRESCREVE
 * cadastro com o que a plataforma informa, e por isso desligado de proposito
 * (`WORKER_SYNC_CADASTROS=false` no `.env` da VPS).
 *
 * Resultado: a coluna nao podia avancar sozinha e o critico ficou VERMELHO POR
 * CONSTRUCAO. Medido na producao em 05/10/2026, no dia da troca: as tres
 * empresas acusadas (2, 63 e 65) tinham posicao gravada ha MINUTOS pelo
 * `sync-posicoes`. Nada estava quebrado — e o unico alarme critico do sistema
 * era falso, todo dia, sem possibilidade de zerar.
 *
 * Alarme que nao volta ao verde nao e ruido a mais: e o alarme verdadeiro a
 * menos, porque quem recebe para de ler as outras vinte verificacoes. O mesmo
 * nome ja tinha cobrado tres dias em 30/08/2026, e o "conserto" daquela vez
 * foi tirar a empresa do modo `api` — calando TRES alarmes sem consertar nada
 * (ver `sincronizacao-prometida-e-desligada.test.ts`).
 *
 * O caso que prova a correcao e o terceiro `it` daqui: `ultima_sync` NULA e
 * posicao de agora tem de dar VERDE. Com a conta antiga ele fica vermelho.
 */

const CHECK = 'sincronizacao_atrasada'

/** Folga da verificacao, em horas. Fora dela, o dado conta como velho. */
const JANELA_HORAS = 26

let tenantId: bigint
let vehicleId: bigint

function verificacao() {
  const v = _paraTeste.VERIFICACOES.find((x) => x.nome === CHECK)
  if (!v) throw new Error(`verificacao "${CHECK}" nao existe`)
  return v
}

function horasAtras(h: number): Date {
  return new Date(Date.now() - h * 60 * 60 * 1000)
}

/**
 * Quantas empresas o banco ja acusa FORA do que este arquivo montou.
 *
 * A verificacao conta o banco inteiro, e a suite roda contra banco real com
 * outras empresas dentro. Afirmar numero absoluto aqui deixaria ARQUIVOS
 * VIZINHOS vermelhos conforme a ordem de execucao — e o culpado ficaria verde.
 */
async function contarGlobal(): Promise<number> {
  const linhas = await prisma.$queryRaw<Array<{ n: bigint }>>`
    SELECT COUNT(*) AS n
    FROM tenants t
    WHERE t.modo_operacao = 'api'
      AND t.status = 'ativo'
      AND t.api_url IS NOT NULL AND t.api_url <> ''
      AND t.id <> ${tenantId}
      AND EXISTS (SELECT 1 FROM vehicles v WHERE v.tenant_id = t.id AND v.status = 'ativo')
      AND (t.ultima_sync IS NULL OR t.ultima_sync < (NOW() AT TIME ZONE 'UTC') - (${JANELA_HORAS} || ' hours')::interval)
      AND NOT EXISTS (
        SELECT 1 FROM last_positions p
        WHERE p.tenant_id = t.id
          AND p.updated_at > (NOW() AT TIME ZONE 'UTC') - (${JANELA_HORAS} || ' hours')::interval
      )
  `
  return Number(linhas[0]?.n ?? 0)
}

/** Empresa em API com endereco de plataforma e um veiculo ATIVO. */
async function empresaCompleta(): Promise<void> {
  await prisma.tenants.update({
    where: { id: tenantId },
    data: { modo_operacao: 'api', status: 'ativo', api_url: 'https://plataforma.exemplo/api', ultima_sync: null },
  })
  await prisma.vehicles.update({ where: { id: vehicleId }, data: { status: 'ativo' } })
}

/** Apaga a posicao da empresa de teste e grava uma com a idade pedida. */
async function posicaoDe(horas: number | null): Promise<void> {
  await prisma.last_positions.deleteMany({ where: { tenant_id: tenantId } })
  if (horas === null) return
  const quando = horasAtras(horas)
  await prisma.last_positions.create({
    data: {
      tenant_id: tenantId, vehicle_id: vehicleId,
      latitude: -23.5505, longitude: -46.6333,
      data_hora: quando, created_at: quando, updated_at: quando,
    },
  })
}

beforeAll(async () => {
  const agora = new Date()
  const marca = String(Date.now()).slice(-8)
  const t = await prisma.tenants.create({
    data: {
      empresa_nome: `SYNC ATRASADA ${marca}`,
      cnpj: `95.${marca.slice(0, 3)}.${marca.slice(3, 6)}/0001-95`,
      email: `sync.atrasada.${Date.now()}@vigia-teste.local`,
      status: 'ativo', plano: 'basico', modo_operacao: 'manual',
      created_at: agora, updated_at: agora,
    },
    select: { id: true },
  })
  tenantId = t.id
  const v = await prisma.vehicles.create({
    data: {
      tenant_id: tenantId, placa: `VGA${marca.slice(0, 4)}`,
      status: 'ativo', created_at: agora, updated_at: agora,
    },
    select: { id: true },
  })
  vehicleId = v.id
})

beforeEach(async () => {
  await prisma.last_positions.deleteMany({ where: { tenant_id: tenantId } })
  await prisma.tenants.update({
    where: { id: tenantId },
    data: { modo_operacao: 'manual', status: 'ativo', api_url: null, ultima_sync: null },
  })
  await prisma.vehicles.update({ where: { id: vehicleId }, data: { status: 'ativo' } })
})

afterAll(async () => {
  await prisma.last_positions.deleteMany({ where: { tenant_id: tenantId } })
  await prisma.vehicles.delete({ where: { id: vehicleId } })
  await prisma.tenants.delete({ where: { id: tenantId } })
})

describe('a verificacao existe e manda olhar o lugar certo', () => {
  it('faz parte das verificacoes, e e critica', () => {
    expect(verificacao().gravidade).toBe('critico')
  })

  /**
   * A mensagem antiga mandava "conferir se o job sync-cadastros esta ligado" —
   * e ele esta desligado DE PROPOSITO. Instrucao que manda ligar o que foi
   * desligado por decisao e pior que nenhuma: ela convida a desfazer a
   * protecao de que a plataforma nao sobrescreve o cadastro do RASTOR.
   */
  it('a mensagem manda olhar a credencial da plataforma, e nao o sync-cadastros', () => {
    const texto = verificacao().detalhe(1)
    expect(texto, 'nao nomeia a credencial').toMatch(/credencial/i)
    expect(texto, 'nao diz onde fica').toMatch(/Plataforma de Rastreamento/i)
    expect(texto, 'ainda manda ligar o job desligado de proposito').not.toMatch(/sync-cadastros/i)
  })
})

describe('o que ela conta', () => {
  /**
   * O CASO QUE PROVA A CORRECAO, e o estado exato da producao em 05/10/2026:
   * o cadastro nunca foi sincronizado (`sync-cadastros` desligado de proposito)
   * e as posicoes estao chegando. Nada esta quebrado — tem de dar verde.
   */
  it('nao acusa empresa cujo cadastro nunca sincronizou mas cuja posicao chegou agora', async () => {
    const antes = await contarGlobal()
    await empresaCompleta()
    await posicaoDe(0)
    expect(
      await verificacao().contar(),
      'o critico voltou a ser vermelho por construcao: ultima_sync NULA com posicao de agora'
    ).toBe(antes)
  })

  /** O estado que ela existe para acusar: nao chega NADA, por nenhuma ponta. */
  it('acusa empresa em API, com veiculo ativo, sem cadastro e sem posicao na janela', async () => {
    const antes = await contarGlobal()
    await empresaCompleta()
    await posicaoDe(JANELA_HORAS + 2)
    expect(await verificacao().contar(), 'a plataforma muda passou despercebida').toBe(antes + 1)
  })

  /** Sem nenhuma posicao jamais gravada, e tambem sem cadastro: muda igual. */
  it('acusa tambem quando a empresa nunca recebeu posicao nenhuma', async () => {
    const antes = await contarGlobal()
    await empresaCompleta()
    await posicaoDe(null)
    expect(await verificacao().contar()).toBe(antes + 1)
  })

  /**
   * A outra ponta que vale como sincronizacao viva: alguem rodou o cadastro
   * pelo botao da tela de Sincronizacao. Nao ha posicao, mas a plataforma
   * respondeu — e e isso que a verificacao pergunta.
   */
  it('nao acusa quando o cadastro foi sincronizado dentro da janela', async () => {
    const antes = await contarGlobal()
    await empresaCompleta()
    await prisma.tenants.update({ where: { id: tenantId }, data: { ultima_sync: horasAtras(1) } })
    await posicaoDe(null)
    expect(await verificacao().contar()).toBe(antes)
  })

  /**
   * Empresa recem-cadastrada: desde 01/10/2026 ela NASCE em modo api, e passa
   * dias ate ter o primeiro veiculo. Acusar aqui seria alarme no primeiro dia
   * de uso — que e o jeito mais rapido de o vigia inteiro virar paisagem.
   */
  it('nao acusa empresa sem veiculo ativo', async () => {
    const antes = await contarGlobal()
    await empresaCompleta()
    await posicaoDe(null)
    await prisma.vehicles.update({ where: { id: vehicleId }, data: { status: 'inativo' } })
    expect(await verificacao().contar()).toBe(antes)
  })

  /** Sem endereco de plataforma quem acusa e `empresa_em_api_sem_plataforma`. */
  it('nao acusa empresa em API sem o endereco da plataforma', async () => {
    const antes = await contarGlobal()
    await empresaCompleta()
    await prisma.tenants.update({ where: { id: tenantId }, data: { api_url: null } })
    await posicaoDe(null)
    expect(await verificacao().contar()).toBe(antes)
  })

  /** Modo manual nao tem plataforma alimentando nada: nao ha o que atrasar. */
  it('nao acusa empresa em modo manual', async () => {
    const antes = await contarGlobal()
    await empresaCompleta()
    await prisma.tenants.update({ where: { id: tenantId }, data: { modo_operacao: 'manual' } })
    await posicaoDe(null)
    expect(await verificacao().contar()).toBe(antes)
  })
})
