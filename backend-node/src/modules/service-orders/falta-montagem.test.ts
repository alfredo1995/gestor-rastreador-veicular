/**
 * Nao se conclui uma OS de instalacao sem ter montado o equipamento.
 *
 * ─── O fluxo, dito pelo dono em 26/08/2026 ───────────────────────────
 *
 *   cliente e venda -> contrato assinado -> OS de instalacao
 *     -> o tecnico instala, e e AI que a montagem nasce
 *       -> ativacao -> faturamento -> regua -> bloqueio
 *
 * ─── O defeito que estes testes impedem ──────────────────────────────
 *
 * `ativarPelaConclusaoDaOs` (v6.8.14) procura a montagem ativa do veiculo
 * quando a OS fecha. Se o tecnico concluisse ANTES de montar, ela gravava
 * `sem_montagem` e a placa ficava sem data de ativacao — que e o marco de onde
 * saem a primeira fatura (pro rata, clausula 12.2) e a vigencia do contrato
 * (13.1). E nada impedia a ordem errada, porque a OS e a montagem NAO SE
 * CONHECEM: nao ha coluna ligando as duas.
 *
 * Barrar a conclusao e o que garante a ordem enquanto esse vinculo nao existe.
 * Avisar nao serviria: a resposta da API e consumida pelo aplicativo do
 * tecnico, e aviso em corpo de resposta ninguem le.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest'

const prismaFalso = {
  service_orders: { findFirst: vi.fn() },
  service_order_checklists: { count: vi.fn() },
  service_order_photos: { count: vi.fn() },
  service_order_items: { count: vi.fn() },
  device_assignments: { findFirst: vi.fn() },
}

vi.mock('../../config/database.js', () => ({
  prisma: prismaFalso, sql: vi.fn(), empty: {},
}))
vi.mock('../../utils/logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}))
// A empresa nao exige checklist, foto, assinatura nem item: assim o unico
// motivo de pendencia possivel nestes testes e a montagem.
vi.mock('../empresa/empresa.parametros.js', () => ({
  parametros: vi.fn(async () => ({
    exigir_checklist: false,
    minimo_fotos: 0,
    exigir_assinatura_cliente: false,
    permitir_finalizar_sem_itens: true,
  })),
}))

const { pendenciasParaConcluir } = await import('./service-orders.service.js')

const TENANT = 2
const ordem = (tipo: string | null, veiculo: bigint | null = 500n) => ({
  id: 77n, tenant_id: BigInt(TENANT), tipo_servico: tipo, vehicle_id: veiculo,
  checklist_forma: null, assinatura: null,
})

beforeEach(() => {
  vi.clearAllMocks()
  prismaFalso.service_order_checklists.count.mockResolvedValue(0)
  prismaFalso.service_order_photos.count.mockResolvedValue(0)
  prismaFalso.service_order_items.count.mockResolvedValue(0)
  prismaFalso.device_assignments.findFirst.mockReset()
})

const chaves = (ps: Array<{ chave: string }>) => ps.map((p) => p.chave)

describe('conclusao de OS exige montagem', () => {
  it('BARRA instalacao sem montagem — o defeito de 26/08/2026', async () => {
    prismaFalso.service_orders.findFirst.mockResolvedValue(ordem('instalacao'))
    prismaFalso.device_assignments.findFirst.mockResolvedValue(null)

    const ps = await pendenciasParaConcluir(77, TENANT)

    expect(chaves(ps)).toContain('montagem')
    // A mensagem precisa dizer O QUE FAZER e POR QUE, porque quem a le esta
    // no cliente, com o carro aberto.
    const p = ps.find((x) => x.chave === 'montagem')!
    expect(p.mensagem).toMatch(/Montar Veiculo/i)
    expect(p.mensagem).toMatch(/ativacao/i)
  })

  it('LIBERA instalacao quando a montagem existe', async () => {
    prismaFalso.service_orders.findFirst.mockResolvedValue(ordem('instalacao'))
    prismaFalso.device_assignments.findFirst.mockResolvedValue({ id: 9n })

    expect(await pendenciasParaConcluir(77, TENANT)).toEqual([])
  })

  it('NAO exige montagem em manutencao nem em retirada', async () => {
    // Manutencao acontece em placa que ja tem montagem; retirada e o oposto de
    // montar. Exigir nelas travaria OS legitima.
    for (const tipo of ['manutencao', 'retirada', 'desinstalacao', 'migracao']) {
      prismaFalso.service_orders.findFirst.mockResolvedValue(ordem(tipo))
      prismaFalso.device_assignments.findFirst.mockResolvedValue(null)

      const ps = await pendenciasParaConcluir(77, TENANT)
      expect(chaves(ps), `${tipo} nao deveria exigir montagem`).not.toContain('montagem')
    }
  })

  it('instalacao sem veiculo pede o veiculo, e nao a montagem', async () => {
    // Sem veiculo nao ha o que montar. Pedir "monte o conjunto" mandaria o
    // tecnico para uma tela que ele nao consegue preencher.
    prismaFalso.service_orders.findFirst.mockResolvedValue(ordem('instalacao', null))

    const ps = await pendenciasParaConcluir(77, TENANT)

    expect(chaves(ps)).toContain('veiculo')
    expect(chaves(ps)).not.toContain('montagem')
    expect(prismaFalso.device_assignments.findFirst).not.toHaveBeenCalled()
  })

  it('procura a montagem ATIVA, escopada por empresa e veiculo', async () => {
    prismaFalso.service_orders.findFirst.mockResolvedValue(ordem('instalacao'))
    prismaFalso.device_assignments.findFirst.mockResolvedValue({ id: 9n })

    await pendenciasParaConcluir(77, TENANT)

    expect(prismaFalso.device_assignments.findFirst.mock.calls[0][0].where).toEqual({
      tenant_id: BigInt(TENANT), vehicle_id: 500n, status: 'ativo',
    })
  })

  it('usa a MESMA deteccao de instalacao da ativacao', async () => {
    // Duas definicoes de "e instalacao" divergiriam no primeiro ajuste, e o
    // resultado seria OS que conclui sem montagem mas nao ativa — ou o
    // contrario. Aqui a prova e que "Instalação" com acento e maiuscula, que
    // so a normalizacao compartilhada aceita, tambem exige montagem.
    prismaFalso.service_orders.findFirst.mockResolvedValue(ordem('INSTALAÇÃO INICIAL'))
    prismaFalso.device_assignments.findFirst.mockResolvedValue(null)

    expect(chaves(await pendenciasParaConcluir(77, TENANT))).toContain('montagem')
  })
})
