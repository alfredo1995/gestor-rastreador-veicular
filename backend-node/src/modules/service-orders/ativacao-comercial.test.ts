/**
 * Concluir a OS de instalacao ativa a montagem — a Ruptura 1 da vistoria.
 *
 * Antes de 26/08/2026, `concluir()` gravava status, avisava o cliente e
 * disparava o NPS. A placa era instalada, a OS fechava, e o ERP nao registrava
 * que o servico tinha comecado — nao havia sequer o conceito de ativacao.
 *
 * A data que estes testes gravam vira DINHEIRO: a clausula 12.2 do contrato
 * calcula a primeira mensalidade pro rata die a partir dela, e a 13.1 conta a
 * vigencia do contrato dela. Por isso `agora` e injetado em todo teste.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest'

const prismaFalso = {
  device_assignments: { findFirst: vi.fn(), update: vi.fn() },
}
const avisos: Array<Record<string, unknown>> = []

vi.mock('../../config/database.js', () => ({ prisma: prismaFalso }))
vi.mock('../../utils/logger.js', () => ({
  logger: {
    info: vi.fn(),
    warn: vi.fn((o: Record<string, unknown>) => { avisos.push(o) }),
    error: vi.fn(),
  },
}))

const { ativarPelaConclusaoDaOs } = await import('./ativacao-comercial.js')
const { efeitoNaAtivacao, exigeMontagem, tipoDaOrdem } = await import('./tipo-de-servico.catalogo.js')

const TENANT = 2n
const AGORA = new Date('2026-08-26T12:00:00Z')
const os = (tipo: string | null, veiculo: bigint | null = 500n) =>
  ({ id: 77n, tipo_servico: tipo, vehicle_id: veiculo })

beforeEach(() => {
  vi.clearAllMocks()
  avisos.length = 0
  prismaFalso.device_assignments.findFirst.mockReset()
  prismaFalso.device_assignments.update.mockReset().mockResolvedValue({ id: 9n })
})

describe('o efeito de cada tipo na cobranca', () => {
  it.each([
    ['instalacao', 'nova'],
    ['Instalação', 'nova'],
    ['INSTALACAO INICIAL', 'nova'],
    ['instalacao/migracao', 'nova'],
    // ATE 27/08/2026 ESTE CASO ESPERAVA `false`, e o teste codificava o
    // defeito que a vistoria apontou: migrar um cliente de outro rastreador E
    // o inicio da nossa prestacao, e a clausula 12.2 conta a primeira
    // mensalidade da ativacao. O errado era a expectativa, nao a regra.
    ['migracao', 'nova'],
    ['Migração de base', 'nova'],
    // A placa ja estava ativa e so o equipamento mudou. Ver `herda`.
    ['troca_equipamento', 'herda'],
    ['manutencao', 'nao'],
    ['retirada', 'nao'],
    ['vistoria', 'nao'],
    ['', 'nao'],
    [null, 'nao'],
  ])('%s -> %s', (tipo, esperado) => {
    expect(efeitoNaAtivacao(tipo as string | null)).toBe(esperado)
  })

  it('DESINSTALACAO nao ativa, apesar de conter "instala"', () => {
    // O oposto de ativar. Sem esta guarda, a OS que TIRA o rastreador
    // marcaria a placa como comercialmente ativa.
    expect(efeitoNaAtivacao('desinstalacao')).toBe('nao')
    expect(efeitoNaAtivacao('DESINSTALAÇÃO')).toBe('nao')
  })

  it('tipo desconhecido nao mexe em cobranca', () => {
    // A coluna e VarChar(50) e sempre foi: ordem antiga ou importada pode ter
    // qualquer texto. O padrao seguro e nao iniciar cobranca nenhuma.
    expect(efeitoNaAtivacao('coisa que ninguem cadastrou')).toBe('nao')
    expect(tipoDaOrdem('coisa que ninguem cadastrou')).toBeNull()
  })

  /**
   * ATIVAR e EXIGIR MONTAGEM sao perguntas diferentes, e a migracao e o caso
   * que separa as duas: ela inicia a cobranca e pode nao ter visita nenhuma —
   * migrar e, muitas vezes, so apontar para a nossa plataforma o aparelho que
   * ja esta no carro.
   */
  it('migracao ativa mas NAO exige montagem', () => {
    expect(efeitoNaAtivacao('migracao')).toBe('nova')
    expect(exigeMontagem('migracao')).toBe(false)
    expect(exigeMontagem('instalacao')).toBe(true)
  })
})

describe('ativacao pela conclusao da OS', () => {
  it('ativa a montagem do veiculo, com a data injetada', async () => {
    prismaFalso.device_assignments.findFirst.mockResolvedValue({ id: 9n, ativado_em: null })

    const r = await ativarPelaConclusaoDaOs(TENANT, os('instalacao'), AGORA)

    expect(r.status).toBe('ativada')
    const gravado = prismaFalso.device_assignments.update.mock.calls[0][0]
    expect(gravado.where).toEqual({ id: 9n })
    // A data e a injetada, e nao `new Date()` — ela decide o pro rata.
    expect(gravado.data.ativado_em).toBe(AGORA)
  })

  it('NAO ativa em OS cujo tipo nao inicia cobranca', async () => {
    const r = await ativarPelaConclusaoDaOs(TENANT, os('manutencao'), AGORA)

    // `nao_e_instalacao` virou `nao_ativa` em 27/08/2026: com a migracao
    // ativando tambem, "nao e instalacao" deixou de descrever o motivo.
    expect(r.status).toBe('nao_ativa')
    // Manutencao acontece em placa que ja fatura; nao pode mover marco nenhum.
    expect(prismaFalso.device_assignments.findFirst).not.toHaveBeenCalled()
    expect(prismaFalso.device_assignments.update).not.toHaveBeenCalled()
  })

  it('IDEMPOTENTE: montagem ja ativada nao tem a data movida', async () => {
    const antes = new Date('2026-01-10T00:00:00Z')
    prismaFalso.device_assignments.findFirst.mockResolvedValue({ id: 9n, ativado_em: antes })

    const r = await ativarPelaConclusaoDaOs(TENANT, os('instalacao'), AGORA)

    expect(r.status).toBe('ja_ativada')
    expect(r.detalhe).toContain('2026-01-10')
    // Mover a data reiniciaria a vigencia do contrato e recalcularia a
    // primeira mensalidade de um cliente que ja paga ha meses.
    expect(prismaFalso.device_assignments.update).not.toHaveBeenCalled()
  })

  it('AVISA quando nao ha montagem para o veiculo — e nao falha', async () => {
    prismaFalso.device_assignments.findFirst.mockResolvedValue(null)

    const r = await ativarPelaConclusaoDaOs(TENANT, os('instalacao'), AGORA)

    expect(r.status).toBe('sem_montagem')
    // Acontece de verdade: OS concluida antes de alguem montar o conjunto.
    // E ordem de trabalho, nao erro — mas precisa aparecer para alguem.
    expect(avisos.find((a) => a.evento === 'ativacao_sem_montagem')).toBeDefined()
  })

  it('OS sem veiculo nao ativa nada', async () => {
    const r = await ativarPelaConclusaoDaOs(TENANT, os('instalacao', null), AGORA)
    expect(r.status).toBe('os_sem_veiculo')
    expect(prismaFalso.device_assignments.findFirst).not.toHaveBeenCalled()
  })

  it('NAO LANCA quando o banco falha — a OS ja foi concluida', async () => {
    prismaFalso.device_assignments.findFirst.mockRejectedValue(new Error('banco fora'))

    // Se lancasse, a conclusao da OS cairia e o tecnico ficaria com a ordem
    // aberta no cliente. Placa sem data se corrige na tela; OS travada, nao.
    const r = await ativarPelaConclusaoDaOs(TENANT, os('instalacao'), AGORA)

    expect(r.status).toBe('ativacao_falha')
    expect(r.detalhe).toContain('banco fora')
  })

  it('pergunta primeiro pela montagem DESTA ordem, escopada por empresa', async () => {
    // A pergunta pelo veiculo era um chute: com troca de rastreador o veiculo
    // acumula montagens, e com uma segunda ordem no mesmo veiculo a busca
    // encontra a montagem da instalacao anterior. Desde 26/08/2026 existe
    // coluna ligando as duas, e a pergunta certa passou a ser possivel.
    prismaFalso.device_assignments.findFirst.mockResolvedValue({ id: 9n, ativado_em: null })

    await ativarPelaConclusaoDaOs(TENANT, os('instalacao'), AGORA)

    const where = prismaFalso.device_assignments.findFirst.mock.calls[0][0].where
    expect(where).toEqual({ tenant_id: TENANT, service_order_id: 77n, status: 'ativo' })
  })

  it('CAI para a busca pelo veiculo quando a montagem nao tem ordem', async () => {
    // As 403 montagens de producao nasceram da sincronizacao, sem ordem
    // nenhuma. Sem este fallback, uma ordem aberta hoje para qualquer uma
    // delas deixaria a placa sem data de ativacao — e sem data nao ha primeira
    // fatura nem vigencia de contrato.
    prismaFalso.device_assignments.findFirst
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ id: 9n, ativado_em: null })

    const r = await ativarPelaConclusaoDaOs(TENANT, os('instalacao'), AGORA)

    expect(prismaFalso.device_assignments.findFirst.mock.calls[1][0].where)
      .toEqual({ tenant_id: TENANT, vehicle_id: 500n, status: 'ativo' })
    expect(r.status).toBe('ativada')
  })
})
