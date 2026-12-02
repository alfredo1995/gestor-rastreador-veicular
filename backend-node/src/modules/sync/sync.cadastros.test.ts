/**
 * A sincronizacao de cadastros que falhava EM SILENCIO.
 *
 * ─── O defeito, medido em producao em 30/08/2026 ──────────────────────
 *
 * A credencial da APOLLOSAT na plataforma passou a ser recusada (HTTP 401) em
 * 28/08 as 16:32. Durante 42 horas o `sync-cadastros` rodou a cada dia e
 * relatou, sem uma linha de erro:
 *
 *     clientes: 0, geocercas: 0, modelos: 0, veiculos: 0, rastreadores: 0
 *     etapas_com_falha: 0    falharam: []
 *
 * A causa era `listar()` devolver `null` em qualquer falha, e quem chamava
 * escrever `if (lista) { await etapa(...) }`. O bloco inteiro era pulado sem
 * registrar nada — e "a plataforma nao tem nada cadastrado" produz
 * exatamente o mesmo resultado.
 *
 * Como `ultima_sync` era carimbado assim mesmo, a verificacao CRITICA
 * `sincronizacao_atrasada` do vigia media o carimbo e dizia OK. Todas as
 * verificacoes ficaram verdes enquanto o mapa mostrava anteontem.
 *
 * ─── O que estes testes afirmam ───────────────────────────────────────
 *
 * Que RECUSA e AUSENCIA deixaram de ter a mesma cara. O terceiro caso e o que
 * impede a correcao de virar alarme falso: plataforma que legitimamente nao
 * tem geocerca nenhuma NAO pode ser acusada de falha.
 *
 * Os dubles substituem so a ESCRITA no banco. O que se testa aqui e a decisao
 * de "a lista veio ou nao", que e onde o defeito morava.
 */

import { describe, it, expect, vi } from 'vitest'

vi.mock('./sync.routes.js', () => ({
  gravarClientes: vi.fn(async () => ({ criados: 0, atualizados: 0, documentos_em_conflito: 0 })),
  gravarGeocercas: vi.fn(async () => ({ criadas: 0, atualizadas: 0, ignoradas: 0 })),
  gravarDispositivos: vi.fn(async () => ({
    veiculos_criados: 0, veiculos_atualizados: 0,
    rastreadores_criados: 0, rastreadores_atualizados: 0,
    chips_criados: 0, chips_atualizados: 0,
    montagens_criadas: 0, montagens_atualizadas: 0,
    chips_linha_em_conflito: 0, veiculos_placa_em_conflito: 0,
    rastreadores_em_estoque: 0, rastreadores_sem_dono: 0,
  })),
}))

vi.mock('../device-models/device-models.service.js', () => ({
  sincronizarModelos: vi.fn(async () => ({ modelos_na_plataforma: 0, criados: 0, atualizados: 0 })),
}))

const { sincronizarCadastros } = await import('./sync.cadastros.js')

/** Um Traccar que responde a mesma coisa em todas as colecoes. */
function traccarQueResponde(r: Record<string, unknown>) {
  const responder = async () => r
  return { getGroups: responder, getGeofences: responder, getAllDevices: responder } as never
}

/** As quatro etapas que a sincronizacao de cadastros tem hoje. */
const ETAPAS = ['clientes', 'geocercas', 'modelos', 'aparelhos']

describe('sincronizacao de cadastros: recusa nao pode parecer base vazia', () => {
  it('HTTP 401 vira falha em TODAS as etapas, e nenhuma conta como feita', async () => {
    const r = await sincronizarCadastros(
      traccarQueResponde({ success: false, http_code: 401, data: { message: 'Unauthorized' } }),
      2
    )

    // O coracao do defeito: antes disto, `falhas` vinha VAZIA.
    expect(r.falhas.map((f) => f.etapa).sort()).toEqual([...ETAPAS].sort())
    expect(r.etapas_ok).toBe(0)

    // O motivo tem de servir a quem investiga: sem o codigo, "falhou" nao
    // distingue credencial de rede — que foi o que custou 42 horas.
    for (const f of r.falhas) {
      expect(f.motivo).toContain('401')
      expect(f.motivo).toContain('Unauthorized')
    }
  })

  it('resposta 2xx que nao e lista tambem e falha, e diz que nao e lista', async () => {
    const r = await sincronizarCadastros(
      traccarQueResponde({ success: true, http_code: 200, data: { erro: 'formato inesperado' } }),
      2
    )

    expect(r.falhas).toHaveLength(ETAPAS.length)
    expect(r.etapas_ok).toBe(0)
    for (const f of r.falhas) expect(f.motivo).toContain('nao e uma lista')
  })

  it('plataforma que responde LISTA VAZIA nao e acusada de falha', async () => {
    const r = await sincronizarCadastros(
      traccarQueResponde({ success: true, http_code: 200, data: [] }),
      2
    )

    // A distincao inteira mora aqui: zero por ausencia continua sendo zero,
    // e nao alarme. Sem este caso a correcao viraria um alarme que toca para
    // quem esta bem — e alarme assim e o que ensina a ignorar os outros.
    expect(r.falhas).toEqual([])
    expect(r.etapas_ok).toBe(ETAPAS.length)
    expect(r.clientes.total).toBe(0)
    expect(r.veiculos.total).toBe(0)
  })

  it('falha em UMA colecao nao derruba as outras', async () => {
    const traccar = {
      getGroups: async () => ({ success: false, http_code: 403, data: { message: 'No permission' } }),
      getGeofences: async () => ({ success: true, http_code: 200, data: [] }),
      getAllDevices: async () => ({ success: true, http_code: 200, data: [] }),
    } as never

    const r = await sincronizarCadastros(traccar, 2)

    expect(r.falhas.map((f) => f.etapa)).toEqual(['clientes'])
    expect(r.falhas[0]?.motivo).toContain('403')
    // As tres restantes rodaram: parcial continua valendo como sincronizacao,
    // e e por isso que `sync-cadastros` ainda carimba `ultima_sync` aqui.
    expect(r.etapas_ok).toBe(3)
  })
})
