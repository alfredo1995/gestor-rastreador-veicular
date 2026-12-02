import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest'
import { tenantDeTeste } from '../../test-support/api.js'
import { prisma } from '../../config/database.js'

/**
 * "O SERVICO RECUSOU" NAO E "O ENDERECO NAO EXISTE".
 *
 * ─── O defeito, medido em producao em 07/10/2026 ──────────────────────
 *
 * A primeira carga das ordens da empresa 66 resolveu 37 enderecos e, a partir
 * dai, tomou **HTTP 429** do Nominatim, seguidamente. O codigo tratava a
 * recusa igual a "nao conheco este endereco": gravava `geocodificado_em` com
 * coordenada nula.
 *
 * `geocodificado_em` e, literalmente, a marca de "ja tentamos, nao tente de
 * novo" — ela existe para o endereco impossivel ("EM FRENTE AO POSTO") nao ser
 * reconsultado para sempre. Com ela gravada por engano, 42 enderecos BONS —
 * "AV. BRASIL, 3455", "AV. COLOMBO, 9727" — ficariam sem mapa PARA SEMPRE, por
 * causa de um minuto de recusa de um servico de terceiro.
 *
 * ─── E a segunda roupa do mesmo defeito, medida em 08/10/2026 ─────────
 *
 * CONSULTA QUE NAO ACONTECEU tambem nao e resposta. Quando o CLIENTE da ordem
 * esta sem cidade, `enderecoParaBusca` recusa a consulta antes da rede — e o
 * codigo gravava a marca assim mesmo. Na empresa 66 isso carimbou 42 ordens,
 * em cinco clientes, como irresoluveis sem que uma unica pergunta tivesse sido
 * feita; os carimbos saiam em milissegundos, sem a pausa de 1,1s da fila, o
 * que e a assinatura de "nao houve chamada". E "Av. Morangueira, 1500" e um
 * endereco que o Nominatim conhece — conferido na mao.
 *
 * O pior: preencher a cidade do cliente nao consertava, porque a marca ja
 * dizia que nao havia o que tentar.
 *
 * E o tipo de defeito que nao da erro, nao reprova build e nao aparece em
 * lugar nenhum: so um mapa que nunca mais aparece. Dai este teste.
 *
 * Aqui o geocodificador e dublado — o que se mede e a DECISAO de gravar ou
 * nao, e nao a rede.
 */

const geocodificarEnderecoLivre = vi.fn()
vi.mock('../../services/geocodificacao.js', () => ({
  geocodificarEnderecoLivre: (...a: unknown[]) => geocodificarEnderecoLivre(...a),
  geocodificar: vi.fn(),
  enderecoParaBusca: vi.fn(),
  semComplemento: (s: string) => s,
  semTipoDeLogradouro: (s: string) => s,
}))

const { coordenadasDoAtendimento } = await import('./mapa-do-atendimento.js')

let tenantA: number
let clienteId: bigint

beforeAll(async () => {
  tenantA = await tenantDeTeste()
  const c = await prisma.clients.findFirst({ where: { tenant_id: BigInt(tenantA) }, select: { id: true } })
  if (!c) throw new Error('semente sem cliente')
  clienteId = c.id
})

afterAll(() => { vi.restoreAllMocks() })

describe('quando o geocodificador recusa', () => {
  it('NAO grava nada — nem a marca de "ja tentamos"', async () => {
    geocodificarEnderecoLivre.mockResolvedValueOnce({ coordenada: null, motivo: 'servico_indisponivel' })

    const campos = await coordenadasDoAtendimento(
      { endereco: 'AV. QUE O SERVICO RECUSOU, 429', client_id: clienteId }, tenantA
    )

    // Vazio = a ordem fica sem `geocodificado_em`, e a proxima gravacao (ou a
    // proxima rodada da carga) tenta de novo. Qualquer campo aqui — inclusive
    // `latitude: null` — fecharia a porta para sempre.
    expect(campos).toEqual({})
  })

  it('NAO grava nada quando a consulta nem chegou a ser feita', async () => {
    geocodificarEnderecoLivre.mockResolvedValueOnce({ coordenada: null, motivo: 'endereco_incompleto' })

    const campos = await coordenadasDoAtendimento(
      { endereco: 'Av. Morangueira, 1500 - Zona 6', client_id: clienteId }, tenantA
    )

    // O endereco e bom; quem falta e a cidade DO CLIENTE. Gravar a marca aqui
    // tranca o mapa desta ordem mesmo depois de alguem completar o cadastro.
    expect(campos).toEqual({})
  })

  it('grava a marca quando o servico RESPONDE que nao conhece o endereco', async () => {
    geocodificarEnderecoLivre.mockResolvedValueOnce({ coordenada: null, motivo: 'nao_encontrado' })

    const campos = await coordenadasDoAtendimento(
      { endereco: 'RUA QUE NAO EXISTE, 1 — EM FRENTE AO POSTO', client_id: clienteId }, tenantA
    )

    expect(campos.latitude).toBeNull()
    expect(campos.longitude).toBeNull()
    // Aqui a marca VAI: insistir num endereco que o servico conhece e nao acha
    // e gastar consulta de um servico limitado a uma por segundo.
    expect(campos.geocodificado_em).toBeInstanceOf(Date)
  })

  it('grava a coordenada quando acha', async () => {
    geocodificarEnderecoLivre.mockResolvedValueOnce({
      coordenada: { latitude: -23.4141509, longitude: -51.9395832 }, motivo: 'achou',
    })

    const campos = await coordenadasDoAtendimento(
      { endereco: 'AV. DUQUE DE CAXIAS, 455', client_id: clienteId }, tenantA
    )

    expect(Number(campos.latitude)).toBeCloseTo(-23.4141509, 6)
    expect(Number(campos.longitude)).toBeCloseTo(-51.9395832, 6)
  })
})
