import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from 'vitest'
import { tenantDeTeste } from '../../test-support/api.js'
import { prisma } from '../../config/database.js'

/**
 * O MAPA DO PONTO DE INSTALACAO — duas promessas que o servidor nao cumpria.
 *
 * ─── 1. "Salve o cadastro de novo para tentar outra vez" ──────────────
 *
 * E o que a ficha diz quando o ponto esta sem mapa. Salvar de novo NAO tentava
 * nada: a reconsulta so acontecia quando o ENDERECO mudava. Ponto que ficou
 * sem coordenada — porque o geocodificador recusou naquele minuto, ou porque
 * foi cadastrado antes do mapa existir — nunca mais ganhava mapa por si so, e
 * a instrucao da tela mandava a pessoa repetir um gesto inerte.
 *
 * ─── 2. E o conserto da 1 agravava a 2: o 429 apagando o que estava bom ──
 *
 * `coordenadasDoEndereco` chamava `geocodificar`, que devolve so a coordenada:
 * "nao conheco este endereco" e "nao vou te atender agora" viravam o mesmo
 * `null`, e a gravacao zerava latitude/longitude e carimbava
 * `geocodificado_em` — a marca de "ja tentamos, nao tente de novo".
 *
 * Esse prejuizo esta medido em `services/geocodificacao.ts`: em 07/10/2026 um
 * minuto de 429 do Nominatim marcou 42 enderecos BONS da empresa 66 como
 * irresoluveis para sempre. O conserto de la foi criar
 * `geocodificarComMotivo`; este caller continuava na porta antiga. E a
 * reconsulta da promessa 1 MULTIPLICA a exposicao, porque passa a consultar a
 * cada gravacao de ponto sem mapa.
 *
 * O geocodificador e dublado: o que se mede aqui e a DECISAO de gravar ou nao,
 * e nao a rede.
 */

const geocodificarComMotivo = vi.fn()
vi.mock('../../services/geocodificacao.js', () => ({
  geocodificarComMotivo: (...a: unknown[]) => geocodificarComMotivo(...a),
  geocodificar: vi.fn(),
  geocodificarEnderecoLivre: vi.fn(),
  enderecoParaBusca: vi.fn(),
}))

const svc = await import('./installation-points.service.js')

const MARCA = 'MAPA DO PONTO'
let tenantId: number

const ACHOU = { coordenada: { latitude: -23.55, longitude: -46.63 }, motivo: 'achou' }
const RECUSOU = { coordenada: null, motivo: 'servico_indisponivel' }
const NAO_EXISTE = { coordenada: null, motivo: 'nao_encontrado' }

beforeAll(async () => { tenantId = await tenantDeTeste() })

/*
 * Limpeza por PREFIXO DE NOME, e nao por lista de ids: quando uma afirmacao
 * falha no meio, a linha que registra o id nunca roda e o ponto fica no banco.
 * Ver [[teste-nao-limpa-dado-compartilhado]].
 */
afterAll(async () => {
  await prisma.installation_points.deleteMany({
    where: { tenant_id: BigInt(tenantId), nome: { startsWith: MARCA } },
  })
})

beforeEach(() => { geocodificarComMotivo.mockReset() })

async function pontoSemMapa(sufixo: string) {
  return prisma.installation_points.create({
    data: {
      tenant_id: BigInt(tenantId), nome: `${MARCA} ${sufixo}`, status: 'ativo',
      endereco: 'RUA JOAQUIM NABUCO, 875', cidade: 'PRESIDENTE PRUDENTE', estado: 'SP',
      latitude: null, longitude: null, created_at: new Date(),
    },
  })
}

describe('o ponto sem coordenada tenta de novo', () => {
  it('salvar de novo RECONSULTA, e e o que torna a instrucao da tela verdade', async () => {
    const ponto = await pontoSemMapa('RECONSULTA')
    geocodificarComMotivo.mockResolvedValue(ACHOU)

    // O corpo que a tela manda: o endereco volta junto, intocado.
    await svc.update(Number(ponto.id), tenantId, {
      endereco: 'RUA JOAQUIM NABUCO, 875', cidade: 'PRESIDENTE PRUDENTE', estado: 'SP',
    })

    expect(
      geocodificarComMotivo,
      'salvar de novo nao tentou nada — a ficha promete que tenta'
    ).toHaveBeenCalledTimes(1)
    const depois = await prisma.installation_points.findUniqueOrThrow({ where: { id: ponto.id } })
    expect(Number(depois.latitude)).toBeCloseTo(-23.55, 2)
  })

  it('ponto que JA TEM mapa nao gasta consulta quando o endereco nao mudou', async () => {
    /*
     * O outro lado da guarda, e o que costuma faltar: sem ele, "reconsulta
     * sempre" ficaria verde e o geocodificador — servico de cortesia, uma
     * consulta por segundo — levaria uma chamada por Salvar de cada ponto.
     */
    const ponto = await prisma.installation_points.create({
      data: {
        tenant_id: BigInt(tenantId), nome: `${MARCA} JA TEM`, status: 'ativo',
        endereco: 'AV. BRASIL, 3455', cidade: 'MARINGA', estado: 'PR',
        latitude: -23.42, longitude: -51.93, created_at: new Date(),
      },
    })
    geocodificarComMotivo.mockResolvedValue(ACHOU)

    await svc.update(Number(ponto.id), tenantId, {
      endereco: 'AV. BRASIL, 3455', cidade: 'MARINGA', estado: 'PR', telefone: '4433334444',
    })

    expect(
      geocodificarComMotivo,
      'reconsultou um ponto que ja tinha mapa — isso gasta a cota por nada'
    ).not.toHaveBeenCalled()
  })
})

describe('"o servico recusou" nao e "o endereco nao existe"', () => {
  it('o 429 NAO apaga a coordenada que estava boa', async () => {
    const ponto = await prisma.installation_points.create({
      data: {
        tenant_id: BigInt(tenantId), nome: `${MARCA} BOA`, status: 'ativo',
        endereco: 'AV. COLOMBO, 9727', cidade: 'MARINGA', estado: 'PR',
        latitude: -23.41, longitude: -51.91, geocodificado_em: new Date('2026-10-01'),
        created_at: new Date(),
      },
    })
    geocodificarComMotivo.mockResolvedValue(RECUSOU)

    // Endereco MUDOU: e o unico caminho que reescreve coordenada de quem tem.
    await svc.update(Number(ponto.id), tenantId, {
      endereco: 'AV. COLOMBO, 9800', cidade: 'MARINGA', estado: 'PR',
    })

    const depois = await prisma.installation_points.findUniqueOrThrow({ where: { id: ponto.id } })
    expect(
      depois.latitude,
      'um minuto de recusa do Nominatim apagou o mapa de um endereco bom'
    ).not.toBeNull()
    expect(Number(depois.latitude)).toBeCloseTo(-23.41, 2)
  })

  it('"nao encontrado" SIM carimba — senao o endereco impossivel e consultado para sempre', async () => {
    /*
     * A outra metade: `geocodificado_em` existe para "EM FRENTE AO POSTO" nao
     * voltar a fila toda vez. Se a guarda de cima virasse "nunca grave nada
     * quando nao achar", a marca deixaria de ser gravada e o endereco
     * impossivel consumiria a cota indefinidamente.
     */
    const ponto = await pontoSemMapa('IMPOSSIVEL')
    geocodificarComMotivo.mockResolvedValue(NAO_EXISTE)

    await svc.update(Number(ponto.id), tenantId, { endereco: 'EM FRENTE AO POSTO' })

    const depois = await prisma.installation_points.findUniqueOrThrow({ where: { id: ponto.id } })
    expect(depois.geocodificado_em, 'sem a marca, o endereco impossivel volta a fila para sempre')
      .not.toBeNull()
    expect(depois.latitude).toBeNull()
  })
})
